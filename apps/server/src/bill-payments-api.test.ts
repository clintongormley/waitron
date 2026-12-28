import * as billReader from "./bill-reader-payment.js";
import * as itemsReader from "./pay-for-items.js";
import * as billSubmissions from "./bill-payments.js";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { fixturePinHash, fixturePasswordHash } from "./testing/known-secret-hashes.js";
import { saveSmtpForTest } from "./testing/saved-smtp.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { cancelItemHttp, cancelItemRequest } from "./testing/cancel-line.js";
import { printSaleReceipt } from "./till-sale.js";
import { captureAlerts } from "@waitron/payments/test/capture-alerts.js";
import { receiptLabelsFor } from "@waitron/country-packs";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { readBillEditState } from "./bill-editing.js";
import { billRefundFields, observedPaymentBody } from "./testing/bill-payment-fixture.js";
import { observedGroupSubmitBody, placeGroups } from "./testing/group-submit-fixture.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { randomUUID } from "node:crypto";
import { loadKeyRing, deleteCredential, putCredential } from "@waitron/credentials";
import { resolveMailDeliveryIn } from "./email-delivery.js";
import { adjustments, createAdjustmentReason } from "@waitron/adjustments";
import { Hono } from "hono";
import { and, eq, inArray, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { setTipsForTest } from "./testing/payment-settings.js";
import {
  ensureFixtureJobRole,
  seedDeviceProfiles,
  seedNode,
  seedDepartmentReceipt,
  seriesWithNextNumber,
} from "@waitron/db/testing/seed.js";
import {
  refunds as refundTable,
  billPayments,
  deviceProfiles,
  devices,
  drawerEntries,
  drawerOpens,
  invoiceSeries,
  printers,
  parties,
  productTakeawayVatRates,
  personRoles,
  personStaffRoles,
  printJobs,
  roles,
  readSettings,
  saveSettings,
  saleLines,
  sales,
  tenders,
  ticketItems,
  withTransaction,
  workingOrderLines,
  workingOrders,
  withFoldedPersonChanges,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import {
  assignMenuToVenue,
  createMenu,
  createCategory,
  createProduct,
  setTakeawayVatRate,
} from "@waitron/menu";
import { verifactuIdentities, verifactuRecords, VerifactuBackend } from "@waitron/fiscal-verifactu";
import { DEFAULT_DEVICE_PROFILES } from "@waitron/layouts";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { createPinThrottle, loginWithPin, persons } from "@waitron/identity";
import {
  captureAttempting,
  cardReaders,
  payments,
  PAYMENTS_SETTINGS,
  type OtherCardMachine,
  SimulatorPaymentProvider,
} from "@waitron/payments";
import type { CollectParams, PaymentResult } from "@waitron/payments";
import { StripeTerminalProvider } from "@waitron/payments-stripe";
import { FakeStripe } from "@waitron/payments-stripe/src/testing/fake-stripe.js";
import { createPrinter } from "@waitron/printing";
import {
  createDepartment,
  createServiceZone,
  departments,
  setProfileServiceAccess,
} from "@waitron/venue-service";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { planVenue } from "@waitron/provisioning";
import {
  basisPointsToDecimal,
  centsToDecimal,
  decimal,
  nodeId as brandNodeId,
  thousandthsToDecimal,
  deviceOrigin,
  jobOrigin,
} from "@waitron/shared";
import { deploymentEnvironment } from "./config.js";
import { DEVICE_COOKIE } from "./device-session.js";
import type { Logger } from "./logger.js";
import { mountRequestId } from "./request-id.js";
import { ALL_MODULES } from "./modules.js";
import { createTable } from "./testing/live-table.js";
import { printedLines, withoutRules } from "./testing/decode-ticket.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { listInvoicePrinter } from "./testing/invoice-printer.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import type { OriginConfig } from "./trading-context.js";
import { mountTillApi } from "./till-api.js";
import { resolveOtherCardMachine } from "./outside-card.js";
import { SESSION_COOKIE } from "./till-session.js";
import { BASIC_ACTIONS, revokedDeviceSessionCookie } from "./testing/session-device.js";
import {
  expectClosedByButton,
  expectStillOpen,
  pressClose,
} from "./testing/exactly-paid-fixture.js";
import "./errors.js";
import { fireAll, openPartyTab, serveLine } from "./testing/serve-line.js";
import { writeGroupedLines } from "./testing/grouped-counter-order.js";
import { todayLine } from "./testing/adjustment-venue.js";
import {
  watchDerivationsAndLock,
  watchedOrder,
  watchingDerivations,
} from "./testing/watched-scrypt.js";
import { floorRow } from "./testing/party-venue.js";
import { combineParties } from "./testing/table-action-fixture.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { disableDevice } from "./device-delete.js";
import { withoutRefundNeeds } from "./testing/refund-advice.js";

vi.mock("node:crypto", async (importOriginal) =>
  (await import("./testing/watched-scrypt.js")).watchedCrypto(await importOriginal()),
);

// The bill payment routes (bill payments design §8 tests 2, 4, 5, 6, 7, 8, 9, 11, 14 and 15, and plan
// D8), driven over HTTP against a provisioned venue that files real Veri*Factu records. Each case
// opens its own tab, so a count read back is that case's alone.
const LOCALE = "es-ES";

const suite = useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provision(db);
  },
});

let backend: FiscalBackend;
let clock: TrustedClock;
let invoiceMailMode: { onboardingIntent: "live" | "demo" | "prepare"; devMode: boolean } = {
  onboardingIntent: "live",
  devMode: false,
};
const invoiceMailRing = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 9).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});
// The suite's mail ring holds no key of this version, so a row it writes cannot be read back.
const unreadableMailRing = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "99",
});
const SMTP = { url: "smtp://smtp.example.test:2525", from: "Venue <venue@example.test>" };
/** Awaited as the till API's mail check returns. */
let afterMailCheck: (() => Promise<void>) | undefined;

interface Venue {
  cfg: OriginConfig;
  offers: ZoneOffers;
  /** Product id by the staff name. */
  productIds: Map<string, string>;
  app: Hono;
  useSimulator: (enabled: boolean) => void;
  cookie: string;
  /** The till device `cookie` names, which its session is on. */
  deviceId: string;
  /** The profile of the till `cookie` names. */
  profileId: string;
  /** `cookie`'s session, with no device cookie beside it. */
  sessionCookie: string;
  /** The operator's session on a handheld whose profile does not allow the drawer. */
  handheldCookie: string;
  /** The handheld device `handheldCookie` names. */
  handheldDeviceId: string;
  /** The profile of the handheld `handheldCookie` names. */
  handheldProfileId: string;
  /** The operator's session on a handheld whose profile does not take cash. */
  noCashCookie: string;
  /** The operator's session on a handheld whose profile carries the seeded handheld actions. */
  seededHandheldCookie: string;
  /** The same, on a profile that also carries `open-cash-drawer`. */
  seededHandheldWithDrawerCookie: string;
  printerId: string;
  /** The session's operator, a member of staff, who does not hold `sale.refund`. */
  staffId: string;
  /** The provisioned admin, who does. */
  adminId: string;
}
let venue: Venue;

// Each product's staff, customer-facing and kitchen names differ (docs/developers/products.md), so
// a surface reading the wrong one is seen.
const MENU: { name: string; customer: string; kitchen: string; price: string }[] = [
  { name: "Paella", customer: "Valencian paella", kitchen: "PAELLA", price: "35.00" },
  { name: "Steak", customer: "Grilled steak", kitchen: "STEAK", price: "25.00" },
  { name: "Wine bottle", customer: "Aged Rioja", kitchen: "WINE", price: "30.00" },
  { name: "Salad", customer: "House salad", kitchen: "SALAD", price: "12.00" },
  { name: "Cake", customer: "Cheesecake", kitchen: "CAKE", price: "18.00" },
  { name: "Beer", customer: "Draught beer", kitchen: "BEER", price: "3.00" },
  { name: "Seafood platter", customer: "Seafood for two", kitchen: "SEAFOOD", price: "100.01" },
  { name: "Octopus", customer: "Galician octopus", kitchen: "OCTOPUS", price: "20.00" },
  { name: "Croquettes", customer: "Ham croquettes", kitchen: "CROQUETTES", price: "10.00" },
  { name: "Bread", customer: "Complimentary bread", kitchen: "BREAD", price: "0.00" },
];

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
      throw new Error("bill-payments-api.test: anchor() is not used");
    },
    currentAnchor: () => null,
  };
}

const quiet = vi.fn<Logger>();

async function provision(db: typeof suite.db): Promise<Venue> {
  clock = systemClock();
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
        taxId: "61000001E",
        legalName: "Accounts SL",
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
          pinHash: fixturePinHash("1234"),
          passwordHash: fixturePasswordHash("dashPass123"),
          email: "owner@example.test",
        },
      },
      ALL_MODULES,
    ),
    { db, modules: ALL_MODULES },
  );
  const cfg: OriginConfig = {
    origin: jobOrigin("dashboard"),
    nodeId: brandNodeId(provisioned.nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
  };
  const seeded = await withTransaction(db, async (tx) => {
    const cat = await createMenu(tx, { name: `Bill payments api menu ${provisioned.nodeId}` });
    const dishes = await createCategory(tx, { name: "Dishes" });
    const productIds = new Map<string, string>();
    for (const item of MENU) {
      const product = await createProduct(tx, {
        categoryId: dishes.id,
        name: item.name,
        customerName: { [LOCALE]: item.customer },
        kitchenName: item.kitchen,
        pricingUnit: "each",
        unitPrice: item.price,
      });
      productIds.set(item.name, product.id);
    }
    await assignMenuToVenue(tx, cat.id);
    const offers = await offerProducts(tx, { zone: "tables" });
    const [person] = await seedPersons(tx, {
      displayName: "Ann",
      pinHash: fixturePinHash("5555"),
      role: "staff",
    });
    const [profile] = await seedDeviceProfiles(tx, {
      name: "Counter till",
      formFactor: "pos",
      capabilities: [...BASIC_ACTIONS, "integrated-card-payment", "open-cash-drawer", "take-cash"],
    });
    const [handheldProfile] = await seedDeviceProfiles(tx, {
      name: "Handheld",
      formFactor: "pos",
      capabilities: [...BASIC_ACTIONS, "take-cash"],
    });
    const [noCashProfile] = await seedDeviceProfiles(tx, {
      name: "Handheld without cash",
      formFactor: "pos",
      capabilities: [...BASIC_ACTIONS],
    });
    const [seededHandheldProfile] = await seedDeviceProfiles(tx, {
      name: "Seeded handheld",
      formFactor: "pos",
      capabilities: [
        ...DEFAULT_DEVICE_PROFILES.find(({ starter }) => starter === "waiter")!.capabilities,
      ],
    });
    const [seededHandheldWithDrawerProfile] = await seedDeviceProfiles(tx, {
      name: "Seeded handheld with drawer",
      formFactor: "pos",
      capabilities: [
        ...DEFAULT_DEVICE_PROFILES.find(({ starter }) => starter === "waiter")!.capabilities,
        "open-cash-drawer",
      ],
    });
    const printer = await createPrinter(tx, {
      name: "Receipts",
      transport: "cloud_poll",
      pollId: `poll-${randomUUID()}`,
      hasCashDrawer: true,
    });
    return {
      productIds,
      offers,
      personId: person!.id,
      profileId: profile!.id,
      handheldProfileId: handheldProfile!.id,
      noCashProfileId: noCashProfile!.id,
      seededHandheldProfileId: seededHandheldProfile!.id,
      seededHandheldWithDrawerProfileId: seededHandheldWithDrawerProfile!.id,
      printerId: printer.id,
    };
  });
  const device = await enrolDeviceForTest(db, cfg, { name: "Bar", profileId: seeded.profileId });
  const sessionOn = async (deviceId: string) =>
    (
      await withTransaction(db, (tx) =>
        loginWithPin(tx, { deviceId, personId: seeded.personId, pin: "5555" }),
      )
    ).token;
  const session = { token: await sessionOn(device.deviceId) };
  // Its profile does not allow the drawer, though its drawer printer has one.
  const handheld = await enrolDeviceForTest(db, cfg, {
    name: "Terrace",
    profileId: seeded.handheldProfileId,
  });
  const noCash = await enrolDeviceForTest(db, cfg, {
    name: "Patio",
    profileId: seeded.noCashProfileId,
  });
  const seededHandheld = await enrolDeviceForTest(db, cfg, {
    name: "Mobile",
    profileId: seeded.seededHandheldProfileId,
  });
  const seededHandheldWithDrawer = await enrolDeviceForTest(db, cfg, {
    name: "Mobile with drawer",
    profileId: seeded.seededHandheldWithDrawerProfileId,
  });
  const [admin] = db.all<{ id: string }>(
    sql`select id from persons where id in (select person_roles.person_id from person_roles join roles on roles.id = person_roles.role_id where roles.built_in_key = 'admin')`,
  );
  await withTransaction(db, async (tx) => {
    const staffRoleId = await ensureFixtureJobRole(tx);
    await tx.insert(personStaffRoles).values({ personId: admin!.id, staffRoleId });
  });
  // Every device prints receipts and slips here; its profile decides whether it opens the drawer.
  db.run(
    sql`update devices set receipt_printer_id = ${seeded.printerId}, payment_slip_printer_id = ${seeded.printerId}, cash_drawer_printer_id = ${seeded.printerId}`,
  );
  const app = new Hono();
  const simulator = new SimulatorPaymentProvider(db);
  let useSimulator = true;
  mountTillApi(
    app,
    {
      admission: testTradingAdmission(),
      db,
      backend,
      clock,
      cfg,
      secureCookies: false,
      venueLocale: LOCALE,
      get cardProvider() {
        return useSimulator ? simulator : undefined;
      },
      refundSimulator: simulator,
      invoiceEmailAvailable: async (tx) => {
        const delivery = await resolveMailDeliveryIn(
          tx,
          invoiceMailRing,
          invoiceMailMode,
          "invoice",
        );
        await afterMailCheck?.();
        return delivery.mode !== "unconfigured";
      },
    },
    quiet,
  );
  return {
    cfg,
    offers: seeded.offers,
    productIds: seeded.productIds,
    app,
    useSimulator: (enabled) => {
      useSimulator = enabled;
    },
    cookie: `${SESSION_COOKIE}=${session.token}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`,
    sessionCookie: `${SESSION_COOKIE}=${session.token}`,
    deviceId: device.deviceId,
    profileId: seeded.profileId,
    handheldCookie: `${SESSION_COOKIE}=${await sessionOn(handheld.deviceId)}; ${DEVICE_COOKIE}=${handheld.deviceId}.${handheld.token}`,
    handheldDeviceId: handheld.deviceId,
    handheldProfileId: seeded.handheldProfileId,
    noCashCookie: `${SESSION_COOKIE}=${await sessionOn(noCash.deviceId)}; ${DEVICE_COOKIE}=${noCash.deviceId}.${noCash.token}`,
    seededHandheldCookie: `${SESSION_COOKIE}=${await sessionOn(seededHandheld.deviceId)}; ${DEVICE_COOKIE}=${seededHandheld.deviceId}.${seededHandheld.token}`,
    seededHandheldWithDrawerCookie: `${SESSION_COOKIE}=${await sessionOn(seededHandheldWithDrawer.deviceId)}; ${DEVICE_COOKIE}=${seededHandheldWithDrawer.deviceId}.${seededHandheldWithDrawer.token}`,
    printerId: seeded.printerId,
    staffId: seeded.personId,
    adminId: admin!.id,
  };
}

const inTx = <T>(fn: (tx: Transaction) => Promise<T>): Promise<T> => withTransaction(suite.db, fn);

function offer(name: string): string {
  return venue.offers.offerFor(venue.productIds.get(name)!);
}

/** A fresh tab at a fresh table carrying one of each named dish, in order (line 1, 2, …). */
async function tabWith(...names: string[]): Promise<string> {
  return inTx(async (tx) => {
    const table = await createTable(tx, {
      label: `M-${randomUUID().slice(0, 8)}`,
      zoneId: venue.offers.zoneId,
    });
    const { tabId } = await openPartyTab(tx, venue.cfg, {
      tableId: table.id,
      lines: names.map((name) => ({ menuItemId: offer(name), quantity: "1" })),
    });
    return tabId;
  });
}

/** {@link tabWith}'s bill with its lines stored grouped: the line route cuts part of a line in place. */
async function groupedTabWith(...names: string[]): Promise<string> {
  return inTx(async (tx) => {
    const table = await createTable(tx, {
      label: `M-${randomUUID().slice(0, 8)}`,
      zoneId: venue.offers.zoneId,
    });
    const { tabId } = await openPartyTab(tx, venue.cfg, { tableId: table.id });
    await writeGroupedLines(
      tx,
      venue.cfg,
      tabId,
      names.map((name) => ({ menuItemId: offer(name), quantity: "1" })),
    );
    return tabId;
  });
}

/** Runs `body` with a contact email on every department's receipt, then restores them. */
async function withContact(body: () => Promise<void>) {
  const original = await inTx((tx) => tx.select().from(departments));
  const receipt = { email: "dining@example.test", phone: "910000000" };
  try {
    await inTx(async (tx) => {
      const rows = await tx.select({ id: departments.id }).from(departments);
      for (const { id } of rows) {
        await seedDepartmentReceipt(tx, id, receipt);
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

function bill120(): Promise<string> {
  return tabWith("Paella", "Steak", "Wine bottle", "Salad", "Cake");
}

async function request(
  method: string,
  path: string,
  body?: unknown,
  cookie = venue.cookie,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const gated =
    /^\/api\/working-orders\/([^/]+)(?:\/(?:invoice-choice|receipt-language|label|place|lines\/\d+))?$/.exec(
      path,
    );
  if (
    gated !== null &&
    method !== "GET" &&
    (body === undefined || (body !== null && typeof body === "object" && !Array.isArray(body)))
  ) {
    body = {
      expectedEdit: await inTx((tx) => readBillEditState(tx, gated[1]!)),
      ...(body as Record<string, unknown>),
    };
  }
  const res = await venue.app.request(path, {
    method,
    headers: { "content-type": "application/json", cookie },
    ...(body === undefined
      ? {}
      : {
          body: JSON.stringify(
            await observedPaymentBody(
              suite.db,
              path,
              await observedGroupSubmitBody(suite.db, path, body),
            ),
          ),
        }),
  });
  const text = await res.text();
  const parsed = res.headers.get("content-type")?.includes("json")
    ? (JSON.parse(text) as Record<string, unknown>)
    : { body: text };
  // A refusal answers `{ error: { code, params } }`; read as its code and params.
  const json = (parsed.error as Record<string, unknown> | undefined) ?? parsed;
  return { status: res.status, json };
}

/** The revision of the party the bill belongs to, as a bill route is sent it. */
async function partyRevisionOf(billId: string): Promise<number> {
  const [row] = await inTx((tx) =>
    tx
      .select({ revision: parties.revision })
      .from(workingOrders)
      .innerJoin(parties, eq(parties.id, workingOrders.partyId))
      .where(eq(workingOrders.id, billId)),
  );
  return row!.revision;
}

/** Moves whole dishes, named by line number, to a new bill of the party, through Move dishes. */
async function splitOff(
  billId: string,
  lineNos: number[],
): Promise<{ status: number; json: Record<string, unknown> }> {
  const path = `/api/bills/${billId}/move-dishes`;
  return request(
    "POST",
    path,
    await observedBillActionBody(suite.db, path, {
      lineIds: await lineIdsOf(billId, lineNos),
      toBillId: null,
      expectedPartyRevision: await partyRevisionOf(billId),
    }),
  );
}

async function lineIdsOf(billId: string, lineNos: number[]): Promise<string[]> {
  const rows = await inTx((tx) =>
    tx
      .select({ id: workingOrderLines.id, lineNo: workingOrderLines.lineNo })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId)),
  );
  return lineNos.map((lineNo) => rows.find((row) => row.lineNo === lineNo)!.id);
}

interface PaymentBody {
  submissionId?: string;
  kind: "contribution" | "share";
  amount?: string;
  shareOf?: number;
  method: "cash" | "card";
  entry?: "manual" | "reader";
  tendered?: string;
  addedTip?: string;
  externalRef?: unknown;
  externalProvider?: unknown;
  externalMachine?: unknown;
  otherCardMachineId?: unknown;
  applied: string;
  tip: string;
}

const configuredMachine = {
  id: "standalone-terminal",
  name: "Patio terminal",
  paysInto: "connected_account",
} as const;

async function configureOtherMachines(otherCardMachines: OtherCardMachine[]) {
  await inTx(async (tx) => {
    const { doc, revision } = await readSettings(tx, PAYMENTS_SETTINGS);
    await saveSettings(tx, PAYMENTS_SETTINGS, {
      doc: { ...doc, otherCardMachines },
      expectedRevision: revision,
      personId: null,
    });
  });
}

function pay(billId: string, body: PaymentBody) {
  return request("POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    ...body,
  });
}

/** A cash contribution of `amount`, handed over exactly. */
function contribute(billId: string, amount: string, submissionId = randomUUID()) {
  return pay(billId, {
    submissionId,
    kind: "contribution",
    amount,
    method: "cash",
    tendered: amount,
    applied: amount,
    tip: "0.00",
  });
}

/** A cash contribution of `amount` received the day before, so giving it back in cash needs the
 * cash permission. */
async function contributeOnEarlierDay(billId: string, amount: string) {
  const earlier = new Date(clock.now().instant.getTime() - 25 * 60 * 60 * 1000);
  const moved = vi.spyOn(clock, "now").mockReturnValue({
    instant: earlier,
    offsetMinutes: 0,
    confident: true,
    confidence: "anchored",
    anchorAgeSeconds: 0,
  });
  try {
    return await contribute(billId, amount);
  } finally {
    moved.mockRestore();
  }
}

/** Pays for one whole dish of a party's bill in cash, handed over exactly, on a bill of its own. */
async function payForDish(partyId: string, billId: string, lineNo: number, amount: string) {
  const [lineId] = await lineIdsOf(billId, [lineNo]);
  return request("POST", `/api/working-orders/${billId}/item-payments`, {
    submissionId: randomUUID(),
    picks: [{ lineId }],
    partyId,
    expectedPartyRevision: await partyRevisionOf(billId),
    expectedEdits: [await inTx((tx) => readBillEditState(tx, billId))],
    method: "cash",
    tendered: amount,
    applied: amount,
    tip: "0.00",
  });
}

function balance(billId: string) {
  return request("GET", `/api/working-orders/${billId}/payments`);
}

async function saleOf(billId: string) {
  return inTx((tx) => tx.select().from(sales).where(eq(sales.workingOrderId, billId)));
}

async function tendersOf(saleId: string) {
  return inTx((tx) =>
    tx
      .select({
        method: tenders.method,
        amount: tenders.amount,
        tip: tenders.tipAmount,
        billPaymentId: tenders.billPaymentId,
      })
      .from(tenders)
      .where(eq(tenders.saleId, saleId)),
  );
}

function fiscalRecordCount(billId: string): number {
  const [row] = suite.db.all<{ count: string }>(sql`
    select cast(count(*) as text) as count
    from verifactu_records r
    join sales s on s.id = r.sale_id
    where s.working_order_id = ${billId}
  `);
  return Number(row!.count);
}

async function lineTotals(billId: string): Promise<string[]> {
  const rows = await inTx((tx) =>
    tx
      .select({ lineTotal: workingOrderLines.lineTotal })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(workingOrderLines.lineNo),
  );
  return rows.map((row) => centsToDecimal(row.lineTotal));
}

async function paymentRows(billId: string) {
  return inTx((tx) =>
    tx.select().from(billPayments).where(eq(billPayments.workingOrderId, billId)),
  );
}

/** The change left the bill open, and the button closes it once. */
const closedByButton = (
  billId: string,
  change: { status: number; json: Record<string, unknown> },
) => expectClosedByButton({ db: suite.db, app: venue.app }, venue.cookie, billId, change);

async function statusOf(billId: string): Promise<string> {
  const [row] = await inTx((tx) =>
    tx
      .select({ status: workingOrders.status })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return row!.status;
}

describe("the balance", () => {
  it("reads a bill with nothing paid as owing its whole total", async () => {
    const billId = await bill120();

    const { status, json } = await balance(billId);

    expect(status).toBe(200);
    expect(json).toMatchObject({
      workingOrderId: billId,
      total: "120.00",
      received: "0.00",
      reserved: "0.00",
      outstanding: "120.00",
      tips: "0.00",
      payments: [],
    });
  });

  it("carries the bill's revision, the one its lines are read at, and moves it when a dish is added", async () => {
    const table = await inTx((tx) =>
      createTable(tx, { label: `M-${randomUUID().slice(0, 8)}`, zoneId: venue.offers.zoneId }),
    );
    const seated = await request("POST", `/api/tables/${table.id}/seat`, {});
    const {
      tabId: billId,
      partyId,
      revision,
    } = seated.json as {
      tabId: string;
      partyId: string;
      revision: number;
    };
    const before = await balance(billId);
    const linesBefore = await request("GET", `/api/working-orders/${billId}/lines`);
    expect(before.json.revision).toBe(linesBefore.json.revision);

    const round = await request("POST", `/api/parties/${partyId}/groups`, {
      submissionId: randomUUID(),
      expectedPartyRevision: revision,
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      groups: [{ lines: [{ menuItemId: offer("Cake"), quantity: "1" }], release: "fire" }],
    });
    expect(round.status).toBe(200);
    const after = await balance(billId);
    const linesAfter = await request("GET", `/api/working-orders/${billId}/lines`);

    expect(after.json).toMatchObject({ total: "18.00", revision: linesAfter.json.revision });
    expect(after.json.revision).toBeGreaterThan(before.json.revision as number);
  });

  it("reads a bill with no lines as owing nothing", async () => {
    const billId = await tabWith();

    const { status, json } = await balance(billId);

    expect(status).toBe(200);
    expect(json).toMatchObject({
      total: "0.00",
      received: "0.00",
      reserved: "0.00",
      outstanding: "0.00",
      payments: [],
    });
  });

  it("reads a presented bill with nothing paid as owing its whole total", async () => {
    const billId = await tabWith("Cake");
    expect((await request("POST", `/api/working-orders/${billId}/place`)).status).toBe(200);

    const { status, json } = await balance(billId);

    expect(status).toBe(200);
    expect(json).toMatchObject({
      status: "placed",
      total: "18.00",
      received: "0.00",
      outstanding: "18.00",
    });
  });

  it("reads an abandoned bill as owing nothing, keeping its total", async () => {
    const billId = await tabWith("Cake");
    expect((await request("DELETE", `/api/working-orders/${billId}`)).status).toBe(200);

    const { json } = await balance(billId);

    expect(json).toMatchObject({ status: "abandoned", total: "18.00", outstanding: "0.00" });
  });

  it("says how each card was taken: keyed on a separate terminal, or at a reader; cash says neither", async () => {
    const billId = await bill120();
    const cash = await contribute(billId, "10.00");
    const keyed = await pay(billId, {
      kind: "contribution",
      amount: "20.00",
      method: "card",
      entry: "manual",
      applied: "20.00",
      tip: "0.00",
    });
    const read = await request("POST", `/api/working-orders/${billId}/payments`, {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "30.00",
      method: "card",
      entry: "reader",
      applied: "30.00",
      tip: "0.00",
      simulationOutcome: "captured",
    });
    const declined = await request("POST", `/api/working-orders/${billId}/payments`, {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "5.00",
      method: "card",
      entry: "reader",
      applied: "5.00",
      tip: "0.00",
      simulationOutcome: "declined",
    });

    expect(keyed.json).toMatchObject({ payment: { entry: "manual" } });
    expect(read.json).toMatchObject({ payment: { entry: "reader" } });
    const { json } = await balance(billId);
    const entryOf = (result: { json: Record<string, unknown> }) =>
      (json.payments as { id: string; entry: unknown }[]).find(
        (payment) => payment.id === (result.json.payment as { id: string }).id,
      )!.entry;
    expect(entryOf(cash)).toBeNull();
    expect(entryOf(keyed)).toBe("manual");
    expect(entryOf(read)).toBe("reader");
    expect(entryOf(declined)).toBe("reader");
  });

  it("says, for each payment, which permission a refund to the card and one in cash need", async () => {
    const billId = await bill120();
    const cash = paymentIdOf(await contribute(billId, "10.00"));
    const keyed = paymentIdOf(
      await pay(billId, {
        kind: "contribution",
        amount: "20.00",
        method: "card",
        entry: "manual",
        applied: "20.00",
        tip: "0.00",
      }),
    );
    const read = paymentIdOf(
      await request("POST", `/api/working-orders/${billId}/payments`, {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "30.00",
        method: "card",
        entry: "reader",
        applied: "30.00",
        tip: "0.00",
        simulationOutcome: "captured",
      }),
    );
    const needsOf = async () => {
      const { json } = await balance(billId);
      const payments = json.payments as { id: string; refundNeeds?: unknown }[];
      return Object.fromEntries(
        [cash, keyed, read].map((id) => [id, payments.find((p) => p.id === id)!.refundNeeds]),
      );
    };

    expect(await needsOf()).toEqual({
      [cash]: { inCash: "payment.take" },
      [keyed]: { toCard: "sale.refund", inCash: "sale.refund" },
      [read]: { toCard: "payment.take", inCash: "sale.refund" },
    });

    const later = new Date(clock.now().instant.getTime() + 25 * 60 * 60 * 1000);
    const moved = vi.spyOn(clock, "now").mockReturnValue({
      instant: later,
      offsetMinutes: 0,
      confident: true,
      confidence: "anchored",
      anchorAgeSeconds: 0,
    });
    try {
      expect(await needsOf()).toEqual({
        [cash]: { inCash: "sale.refund" },
        [keyed]: { toCard: "sale.refund", inCash: "sale.refund" },
        [read]: { toCard: "payment.take", inCash: "sale.refund" },
      });
    } finally {
      moved.mockRestore();
    }
  });

  it("returns a received reader payment's card digits before and after a partial refund", async () => {
    const billId = await bill120();
    const readerPayment = (amount: string, simulationOutcome: "captured" | "declined") =>
      request("POST", `/api/working-orders/${billId}/payments`, {
        submissionId: randomUUID(),
        kind: "contribution",
        amount,
        method: "card",
        entry: "reader",
        applied: amount,
        tip: "0.00",
        simulationOutcome,
      });
    const received = paymentIdOf(await readerPayment("40.00", "captured"));
    const noDigits = paymentIdOf(await readerPayment("10.00", "captured"));
    const declined = paymentIdOf(await readerPayment("5.00", "declined"));
    const cash = paymentIdOf(await contribute(billId, "10.00"));
    const keyed = paymentIdOf(
      await pay(billId, {
        kind: "contribution",
        amount: "20.00",
        method: "card",
        entry: "manual",
        applied: "20.00",
        tip: "0.00",
      }),
    );
    const providerRowsWithDigits = await inTx((tx) =>
      tx
        .update(payments)
        .set({ cardLast4: "0817" })
        .where(inArray(payments.billPaymentId, [received, declined, keyed]))
        .returning({ id: payments.billPaymentId }),
    );
    expect(providerRowsWithDigits.map(({ id }) => id).sort()).toEqual(
      [received, declined, keyed].sort(),
    );

    const before = await balance(billId);
    expect(before.status).toBe(200);
    const rows = before.json.payments as { id: string; cardLast4?: string }[];
    expect(rows.find(({ id }) => id === received)?.cardLast4).toBe("0817");
    for (const id of [noDigits, declined, cash, keyed]) {
      const row = rows.find((payment) => payment.id === id);
      expect(row).toBeDefined();
      expect(row).not.toHaveProperty("cardLast4");
    }

    const refunded = await refund(billId, received, { appliedAmount: "10.00", tipAmount: "0.00" });
    expect(refunded.json).toMatchObject({ refund: { paymentId: received, state: "completed" } });
    expect((await balance(billId)).json.payments).toContainEqual(
      expect.objectContaining({ id: received, cardLast4: "0817" }),
    );
  });

  it("answers an unknown bill as not found", async () => {
    const { status, json } = await balance(randomUUID());
    expect(status).toBe(404);
    expect(json).toMatchObject({ code: "working_order.not_found" });
  });

  it("answers a bill id that is not an id as not found", async () => {
    const { status, json } = await balance("table-4");
    expect(status).toBe(404);
    expect(json).toEqual({
      code: "working_order.not_found",
      params: { workingOrderId: "table-4" },
    });
  });

  it("answers a preview of an unknown bill as not found", async () => {
    const unknown = randomUUID();

    const { status, json } = await request(
      "POST",
      `/api/working-orders/${unknown}/payments/preview`,
      {
        kind: "contribution",
        amount: "10.00",
        method: "cash",
        tendered: "10.00",
      },
    );

    expect(status).toBe(404);
    expect(json).toEqual({ code: "working_order.not_found", params: { workingOrderId: unknown } });
  });
});

describe("payments and Check the table", () => {
  async function seatedCake() {
    return inTx(async (tx) => {
      const { id: tableId } = await createTable(tx, {
        label: `M-${randomUUID().slice(0, 8)}`,
        zoneId: venue.offers.zoneId,
      });
      const { tabId, partyId } = await openPartyTab(tx, venue.cfg, { tableId });
      await placeGroups(tx, venue.cfg, partyId, {
        billId: tabId,
        operatorId: venue.staffId,
        groups: [{ release: "fire", lines: [{ menuItemId: offer("Cake"), quantity: "1" }] }],
      });
      return { tabId, partyId, tableId };
    });
  }

  async function quietAt(tableId: string, now: number) {
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      return (await floorRow({ db: suite.db }, tableId)).signals.find(
        ({ kind }) => kind === "quiet_table",
      );
    } finally {
      clock.mockRestore();
    }
  }

  it("counts a received contribution and permanently stops after the rest is paid without a bill request", async () => {
    const { tabId, tableId } = await seatedCake();

    expect(await contribute(tabId, "5.00")).toMatchObject({ status: 200 });
    const [part] = await paymentRows(tabId);
    const due = Date.parse(part!.receivedAt!) + 20 * 60_000;
    expect(await quietAt(tableId, due)).toEqual({
      kind: "quiet_table",
      dueAt: new Date(due).toISOString(),
    });
    expect(await contribute(tabId, "13.00")).toMatchObject({
      status: 200,
      json: { balance: { status: "settled" } },
    });
    expect(await quietAt(tableId, due + 60 * 60_000)).toBeUndefined();
  });

  it.each(["payment", "print"])(
    "stops Quiet when a zero bill closes by %s after another bill was paid",
    async (method) => {
      const { tabId, partyId, tableId } = await seatedCake();
      const next = await request("POST", `/api/parties/${partyId}/bills`, {
        expectedPartyRevision: await partyRevisionOf(tabId),
      });
      expect(next.status, JSON.stringify(next.json)).toBe(200);
      const zeroBillId = next.json.billId as string;
      await inTx((tx) =>
        placeGroups(tx, venue.cfg, partyId, {
          billId: zeroBillId,
          operatorId: venue.staffId,
          groups: [{ release: "fire", lines: [{ menuItemId: offer("Bread"), quantity: "1" }] }],
        }),
      );

      expect(await contribute(tabId, "18.00")).toMatchObject({
        status: 200,
        json: { balance: { status: "settled" } },
      });
      const afterQuietDelay = Date.now() + 60 * 60_000;
      expect(await quietAt(tableId, afterQuietDelay)).toMatchObject({ kind: "quiet_table" });
      if (method === "print") {
        const printed = await request(
          "POST",
          `/api/parties/${partyId}/end-meal`,
          {
            billId: zeroBillId,
            expectedPartyRevision: await partyRevisionOf(zeroBillId),
            expectedEdits: [await inTx((tx) => readBillEditState(tx, zeroBillId))],
            printAnyway: true,
            submissionId: randomUUID(),
          },
          venue.seededHandheldCookie,
        );
        expect(printed.status, JSON.stringify(printed.json)).toBe(200);
        expect(await statusOf(zeroBillId)).toBe("settled");
      } else {
        expect(await contribute(zeroBillId, "0.00")).toMatchObject({
          status: 200,
          json: { balance: { status: "settled", total: "0.00" } },
        });
      }
      expect(await quietAt(tableId, afterQuietDelay)).toBeUndefined();
    },
  );

  it("keeps Quiet stopped when staff open, print and reopen a later bill for the same party", async () => {
    const { tabId, partyId, tableId } = await seatedCake();
    expect(await contribute(tabId, "18.00")).toMatchObject({
      status: 200,
      json: { balance: { status: "settled" } },
    });

    const next = await request("POST", `/api/parties/${partyId}/bills`, {
      expectedPartyRevision: await partyRevisionOf(tabId),
    });
    expect(next.status, JSON.stringify(next.json)).toBe(200);
    const billId = next.json.billId as string;
    await inTx((tx) =>
      placeGroups(tx, venue.cfg, partyId, {
        billId,
        operatorId: venue.staffId,
        groups: [{ release: "fire", lines: [{ menuItemId: offer("Cake"), quantity: "1" }] }],
      }),
    );
    await inTx((tx) => serveLine(tx, venue.cfg, billId, 1));
    await printOrderForTest(
      { db: suite.db, backend, clock, admission: testTradingAdmission() },
      { ...venue.cfg, origin: deviceOrigin(venue.deviceId) },
      billId,
      venue.staffId,
    );
    const reopened = await request("POST", `/api/working-orders/${billId}/split-after-print`, {});
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    expect(await statusOf(reopened.json.billId as string)).toBe("open");
    expect(await quietAt(tableId, Date.now() + 60 * 60_000)).toBeUndefined();
  });

  it.each([false, true])(
    "keeps the surviving party's stop when it was previously paid: %s",
    async (survivorPaid) => {
      const into = await seatedCake();
      const from = await seatedCake();
      expect(await contribute((survivorPaid ? into : from).tabId, "18.00")).toMatchObject({
        status: 200,
        json: { balance: { status: "settled" } },
      });
      await inTx((tx) =>
        combineParties(tx, venue.cfg, {
          from: from.partyId,
          into: into.partyId,
          tables: "join",
          operatorId: venue.staffId,
        }),
      );
      const warning = await quietAt(into.tableId, Date.now() + 60 * 60_000);
      if (survivorPaid) expect(warning).toBeUndefined();
      else expect(warning?.kind).toBe("quiet_table");
    },
  );
});

describe("payments on a presented table bill", () => {
  it("refuses a payment whose dining choice disagrees with its stored bill", async () => {
    const billId = await tabWith("Cake");

    const paid = await request("POST", `/api/working-orders/${billId}/payments`, {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      dining: "takeaway",
      tendered: "18.00",
      applied: "18.00",
      tip: "0.00",
    });

    expect(paid).toMatchObject({ status: 409, json: { code: "working_order.out_of_date" } });
    expect(fiscalRecordCount(billId)).toBe(0);
  });

  it("takes the first part after presentation and files one invoice when the rest is paid", async () => {
    const billId = await tabWith("Cake");
    expect((await request("POST", `/api/working-orders/${billId}/place`)).status).toBe(200);

    const preview = await request("POST", `/api/working-orders/${billId}/payments/preview`, {
      kind: "contribution",
      amount: "5.00",
      method: "cash",
      tendered: "5.00",
    });
    expect(preview).toMatchObject({ status: 200, json: { applied: "5.00" } });

    const part = await contribute(billId, "5.00");
    expect(part).toMatchObject({
      status: 200,
      json: { balance: { status: "placed", received: "5.00", outstanding: "13.00" } },
    });
    expect(fiscalRecordCount(billId)).toBe(0);

    const rest = await contribute(billId, "13.00");
    expect(rest).toMatchObject({
      status: 200,
      json: {
        balance: { status: "settled", received: "18.00", outstanding: "0.00" },
        invoice: { total: "18.00" },
      },
    });
    expect(fiscalRecordCount(billId)).toBe(1);
  });

  /** One cash share of the whole bill, as Find a bill's Pay sends it for `applied`. */
  const wholeCash = (billId: string, applied: string) =>
    pay(billId, {
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "20.00",
      applied,
      tip: "0.00",
    });

  it("refuses cash for the whole bill at what it owed before another device took part of it, and writes nothing", async () => {
    const billId = await tabWith("Cake");
    expect((await request("POST", `/api/working-orders/${billId}/place`)).status).toBe(200);
    expect((await contribute(billId, "5.00")).status).toBe(200);

    const refused = await wholeCash(billId, "18.00");

    expect(refused).toMatchObject({
      status: 409,
      json: {
        code: "bill.allocation_changed",
        params: { workingOrderId: billId, preview: { applied: "13.00" } },
      },
    });
    expect(await paymentRows(billId)).toHaveLength(1);
    expect(fiscalRecordCount(billId)).toBe(0);
  });

  it("refuses cash for the whole bill once another device has settled it, and writes nothing", async () => {
    const billId = await tabWith("Cake");
    expect((await request("POST", `/api/working-orders/${billId}/place`)).status).toBe(200);
    expect((await contribute(billId, "18.00")).status).toBe(200);

    const refused = await wholeCash(billId, "18.00");

    expect(refused).toMatchObject({
      status: 409,
      json: { code: "working_order.not_open", params: { workingOrderId: billId } },
    });
    expect(await paymentRows(billId)).toHaveLength(1);
    expect(fiscalRecordCount(billId)).toBe(1);
  });
});

describe("a contribution (design §8 test 2)", () => {
  it("leaves €70.00 outstanding on a €120.00 bill, changes no line's price, and issues no invoice", async () => {
    const billId = await bill120();
    const before = await lineTotals(billId);

    const paid = await contribute(billId, "50.00");

    expect(paid.status).toBe(200);
    expect(paid.json).toMatchObject({
      outcome: "received",
      payment: {
        kind: "contribution",
        method: "cash",
        applied: "50.00",
        tip: "0.00",
        tendered: "50.00",
        change: "0.00",
        state: "received",
      },
      balance: { total: "120.00", received: "50.00", outstanding: "70.00" },
    });
    expect(paid.json.invoice).toBeUndefined();
    expect(await lineTotals(billId)).toEqual(before);
    expect(await saleOf(billId)).toEqual([]);
    expect(fiscalRecordCount(billId)).toBe(0);
    expect((await balance(billId)).json).toMatchObject({ outstanding: "70.00" });
  });

  it("gives the change of a cash contribution back and records it nowhere", async () => {
    const billId = await bill120();

    const paid = await pay(billId, {
      kind: "contribution",
      amount: "20.00",
      method: "cash",
      tendered: "50.00",
      applied: "20.00",
      tip: "0.00",
    });

    expect(paid.status).toBe(200);
    expect(paid.json).toMatchObject({
      payment: { applied: "20.00", tip: "0.00", tendered: "50.00", change: "30.00" },
      balance: { outstanding: "100.00" },
    });
  });

  it("opens the till's cash drawer with an audited drawer open naming the bill payment", async () => {
    const billId = await bill120();

    const paid = await contribute(billId, "10.00");

    const paymentId = (paid.json.payment as { id: string }).id;
    const opens = await inTx((tx) =>
      tx.select().from(drawerOpens).where(eq(drawerOpens.billPaymentId, paymentId)),
    );
    expect(opens).toMatchObject([
      { reason: "bill_payment", saleId: null, deviceId: venue.deviceId },
    ]);
  });

  it("opens the device's chosen drawer, not its receipt printer's, though both have a drawer", async () => {
    const till = await withTransaction(suite.db, async (tx) => {
      const [profile] = await seedDeviceProfiles(tx, {
        name: "Drawer till",
        formFactor: "pos",
        capabilities: [...BASIC_ACTIONS, "open-cash-drawer", "take-cash"],
      });
      const printer = (name: string) =>
        createPrinter(tx, {
          name,
          transport: "cloud_poll",
          pollId: `poll-${randomUUID()}`,
          hasCashDrawer: true,
        });
      const receipt = await printer("Counter receipts");
      const drawer = await printer("Counter drawer");
      return { profileId: profile!.id, receiptId: receipt.id, drawerId: drawer.id };
    });
    const device = await enrolDeviceForTest(suite.db, venue.cfg, {
      name: "Counter",
      profileId: till.profileId,
    });
    suite.db.run(
      sql`update devices set receipt_printer_id = ${till.receiptId}, payment_slip_printer_id = ${till.receiptId}, cash_drawer_printer_id = ${till.drawerId} where id = ${device.deviceId}`,
    );
    const session = await inTx((tx) =>
      loginWithPin(tx, { deviceId: device.deviceId, personId: venue.staffId, pin: "5555" }),
    );
    const billId = await bill120();

    const paid = await request(
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "10.00",
        method: "cash",
        tendered: "10.00",
        applied: "10.00",
        tip: "0.00",
      },
      `${SESSION_COOKIE}=${session.token}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`,
    );

    expect(paid.status).toBe(200);
    const paymentId = (paid.json.payment as { id: string }).id;
    const opens = await inTx((tx) =>
      tx.select().from(drawerOpens).where(eq(drawerOpens.billPaymentId, paymentId)),
    );
    expect(opens).toMatchObject([
      { reason: "bill_payment", deviceId: device.deviceId, printerId: till.drawerId },
    ]);
    expect(
      suite.db.all<{ printerId: string }>(
        sql`select printer_id as printerId from print_jobs where kind = 'drawer' and printer_id in (${till.receiptId}, ${till.drawerId})`,
      ),
    ).toEqual([{ printerId: till.drawerId }]);
  });

  it("opens no drawer for cash taken on a handheld whose profile does not allow the drawer", async () => {
    const billId = await bill120();

    const paid = await request(
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "10.00",
        method: "cash",
        tendered: "10.00",
        applied: "10.00",
        tip: "0.00",
      },
      venue.handheldCookie,
    );

    expect(paid.status).toBe(200);
    const paymentId = (paid.json.payment as { id: string }).id;
    const opens = await inTx((tx) =>
      tx.select().from(drawerOpens).where(eq(drawerOpens.billPaymentId, paymentId)),
    );
    expect(opens).toEqual([]);
  });

  async function cashTenOn(cookie: string) {
    const billId = await bill120();
    return request(
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "10.00",
        method: "cash",
        tendered: "10.00",
        applied: "10.00",
        tip: "0.00",
      },
      cookie,
    );
  }

  it("attributes both devices' cash to the waiter and skips the drawer on the till", async () => {
    const floatId = randomUUID();
    await inTx(async (tx) =>
      tx.run(sql`insert into waiter_floats (id, person_id, opened_at)
      values (${floatId}, ${venue.staffId}, '2026-09-27T12:00:00.000Z')`),
    );
    try {
      const devices = [venue.deviceId, venue.handheldDeviceId];
      const paymentIds = [];
      const jobsBefore = drawerJobCount();
      for (const cookie of [venue.cookie, venue.handheldCookie]) {
        const paid = await cashTenOn(cookie);
        expect(paid.status).toBe(200);
        paymentIds.push(paymentIdOf(paid));
      }
      for (const [index, paymentId] of paymentIds.entries()) {
        expect(
          (await suite.db.select().from(billPayments).where(eq(billPayments.id, paymentId)))[0],
        ).toMatchObject({ waiterFloatId: floatId, deviceId: devices[index] });
        expect(
          await suite.db
            .select()
            .from(drawerEntries)
            .where(eq(drawerEntries.billPaymentId, paymentId)),
        ).toEqual([]);
        expect(
          await suite.db.select().from(drawerOpens).where(eq(drawerOpens.billPaymentId, paymentId)),
        ).toEqual([]);
      }
      expect(drawerJobCount()).toBe(jobsBefore);
      expect(
        await request("GET", "/api/waiter-float", undefined, venue.handheldCookie),
      ).toMatchObject({
        status: 200,
        json: { float: { guestCash: "20.00", paymentCount: 2 } },
      });
    } finally {
      await inTx(async (tx) =>
        tx.run(sql`update waiter_floats set
        settled_at = '2026-09-27T12:01:00.000Z', settlement_drawer_id = ${venue.printerId},
        first_count = 0, expected_at_settlement = 0 where id = ${floatId}`),
      );
    }
  });

  it("a cash bill payment from a device on the seeded handheld profile opens no drawer", async () => {
    const jobsBefore = drawerJobCount();

    const paid = await cashTenOn(venue.seededHandheldCookie);

    expect(paid.json.code).toBeUndefined();
    expect(paid.status).toBe(200);
    const paymentId = (paid.json.payment as { id: string }).id;
    const opens = await inTx((tx) =>
      tx.select().from(drawerOpens).where(eq(drawerOpens.billPaymentId, paymentId)),
    );
    expect(opens).toEqual([]);
    expect(drawerJobCount()).toBe(jobsBefore);
  });

  it("the same cash payment opens the drawer once the profile also allows it", async () => {
    const jobsBefore = drawerJobCount();

    const paid = await cashTenOn(venue.seededHandheldWithDrawerCookie);

    expect(paid.json.code).toBeUndefined();
    expect(paid.status).toBe(200);
    const paymentId = (paid.json.payment as { id: string }).id;
    const opens = await inTx((tx) =>
      tx.select().from(drawerOpens).where(eq(drawerOpens.billPaymentId, paymentId)),
    );
    expect(opens).toHaveLength(1);
    expect(drawerJobCount()).toBe(jobsBefore + 1);
  });

  it("refuses cash from a device whose profile does not take cash, writing nothing", async () => {
    const billId = await bill120();

    const refused = await request(
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "10.00",
        method: "cash",
        tendered: "10.00",
        applied: "10.00",
        tip: "0.00",
      },
      venue.noCashCookie,
    );

    expect(refused).toMatchObject({ status: 403, json: { code: "device.cash_not_allowed" } });
    expect(await paymentRows(billId)).toEqual([]);
  });

  it("takes the whole bill by card on a device that does not take cash, after refusing its cash part", async () => {
    const billId = await tabWith("Octopus");
    const ask = { kind: "contribution", tip: "0.00" } as const;

    const cashPart = await request(
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        ...ask,
        submissionId: randomUUID(),
        amount: "5.00",
        method: "cash",
        tendered: "5.00",
        applied: "5.00",
      },
      venue.noCashCookie,
    );
    expect(cashPart).toMatchObject({ status: 403, json: { code: "device.cash_not_allowed" } });

    const cardPart = await request(
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        ...ask,
        submissionId: randomUUID(),
        amount: "20.00",
        method: "card",
        entry: "manual",
        applied: "20.00",
      },
      venue.noCashCookie,
    );
    expect(cardPart.status).toBe(200);
    expect(await paymentRows(billId)).toHaveLength(1);
    expect(await statusOf(billId)).toBe("settled");
  });

  it.each([
    { entry: "manual", extra: { externalProvider: null }, field: "externalProvider" },
    {
      entry: "manual",
      extra: { externalProvider: ["connected_account"] },
      field: "externalProvider",
    },
    { entry: "manual", extra: { externalProvider: "bank" }, field: "externalProvider" },
    { entry: "manual", extra: { externalMachine: 17 }, field: "externalMachine" },
    {
      entry: "reader",
      extra: { externalProvider: "connected_account" },
      field: "externalProvider",
    },
  ] as const)(
    "refuses outside-card details $extra on $entry entry",
    async ({ entry, extra, field }) => {
      const result = await pay(await bill120(), {
        kind: "contribution",
        amount: "40.00",
        method: "card",
        entry,
        applied: "40.00",
        tip: "0.00",
        ...extra,
      });
      expect(result.status).toBe(400);
      expect(result.json).toMatchObject({ code: "management.request_invalid", params: { field } });
    },
  );

  it.each([
    { method: "card", entry: "reader", extra: { externalRef: "OP-1" }, field: "externalRef" },
    { method: "card", entry: "manual", extra: { externalRef: 17 }, field: "externalRef" },
    { method: "cash", extra: { readerId: "reader-1", tendered: "40.00" }, field: "readerId" },
    {
      method: "card",
      entry: "manual",
      extra: { simulationOutcome: "captured" },
      field: "simulationOutcome",
    },
    {
      method: "card",
      entry: "reader",
      extra: { simulationOutcome: "lost" },
      field: "simulationOutcome",
    },
  ] as const)(
    "refuses $extra on a $method payment the field does not belong to",
    async ({ method, extra, field, ...rest }) => {
      const result = await pay(await bill120(), {
        kind: "contribution",
        amount: "40.00",
        method,
        ...rest,
        applied: "40.00",
        tip: "0.00",
        ...extra,
      });
      expect(result.status).toBe(400);
      expect(result.json).toMatchObject({ code: "management.request_invalid", params: { field } });
    },
  );

  it("records a hand-keyed card with its manual payment row, linked to the bill payment", async () => {
    const billId = await bill120();

    const paid = await pay(billId, {
      kind: "contribution",
      amount: "40.00",
      method: "card",
      entry: "manual",
      externalRef: "OP-7781",
      externalProvider: "other",
      externalMachine: "Bank counter",
      applied: "40.00",
      tip: "0.00",
    });

    expect(paid.status).toBe(200);
    expect(paid.json.payment).toMatchObject({
      externalRef: "OP-7781",
      externalProvider: "other",
      externalMachine: "Bank counter",
    });
    expect((await balance(billId)).json.payments).toEqual(
      expect.arrayContaining([expect.objectContaining({ externalMachine: "Bank counter" })]),
    );
    const paymentId = (paid.json.payment as { id: string }).id;
    const rows = await inTx((tx) =>
      tx.select().from(payments).where(eq(payments.billPaymentId, paymentId)),
    );
    expect(rows).toMatchObject([
      {
        provider: "manual",
        state: "captured",
        amount: 4000,
        externalRef: "OP-7781",
        saleId: null,
        requestedBy: venue.staffId,
      },
    ]);
    const opens = await inTx((tx) =>
      tx.select().from(drawerOpens).where(eq(drawerOpens.billPaymentId, paymentId)),
    );
    expect(opens).toMatchObject([
      { reason: "card_slip", saleId: null, deviceId: venue.deviceId, printerId: venue.printerId },
    ]);
  });

  it("records a configured SumUp machine as another bank while SumUp is disconnected", async () => {
    onTestFinished(() => configureOtherMachines([]));
    await configureOtherMachines([configuredMachine]);
    await expect(
      inTx((tx) => resolveOtherCardMachine(tx, configuredMachine.id, true)),
    ).resolves.toEqual({
      externalMachine: "Patio terminal",
      externalProvider: "other",
    });
  });

  it("refuses a missing machine, then records and replays a configured machine payment", async () => {
    onTestFinished(async () => {
      await configureOtherMachines([]);
      await inTx((tx) => deleteCredential(tx, { personId: null, purpose: "payments.sumup" }));
    });
    const billId = await bill120();
    const ring = loadKeyRing({
      WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
      WAITRON_CREDENTIALS_KEY_VERSION: "1",
    });
    await inTx((tx) =>
      putCredential(tx, ring, {
        personId: null,
        purpose: "payments.sumup",
        value: { apiKey: "test-key", merchantCode: "test-merchant" },
      }),
    );
    const body = {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "40.00",
      method: "card",
      entry: "manual",
      externalRef: "OP-7781",
      otherCardMachineId: configuredMachine.id,
      applied: "40.00",
      tip: "0.00",
    } as const;
    const jobsBefore = drawerJobCount();
    const refusal = {
      status: 400,
      json: { code: "management.request_invalid", params: { field: "otherCardMachineId" } },
    };
    expect(await pay(billId, body)).toEqual(refusal);
    await configureOtherMachines([configuredMachine]);
    expect(await pay(billId, { ...body, externalMachine: "Wrong machine" })).toEqual(refusal);
    expect(await pay(billId, { ...body, externalProvider: "other" })).toEqual(refusal);
    expect(await paymentRows(billId)).toEqual([]);
    expect(drawerJobCount()).toBe(jobsBefore);

    const paid = await pay(billId, body);
    expect(paid.status).toBe(200);
    expect(paid.json.payment).toMatchObject({
      externalRef: "OP-7781",
      externalProvider: "connected_account",
      externalMachine: "Patio terminal",
    });
    await configureOtherMachines([]);
    const replay = await pay(billId, body);
    expect(replay.status).toBe(200);
    expect(replay.json.payment).toEqual(withoutRefundNeeds(paid.json.payment));
    expect(await paymentRows(billId)).toHaveLength(1);
    expect(drawerJobCount()).toBe(jobsBefore + 1);
  });

  it("replays a presented bill's whole payment on a machine removed since it was recorded", async () => {
    onTestFinished(() => configureOtherMachines([]));
    const billId = await bill120();
    expect((await request("POST", `/api/working-orders/${billId}/place`, {})).status).toBe(200);
    await configureOtherMachines([{ ...configuredMachine, paysInto: "other" }]);
    const path = `/api/working-orders/${billId}/payments`;
    const body = {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "card",
      entry: "manual",
      otherCardMachineId: configuredMachine.id,
      applied: "120.00",
      tip: "0.00",
    };
    const paid = await request("POST", path, body);
    expect(paid.status).toBe(200);
    expect(paid.json).toMatchObject({
      outcome: "received",
      payment: { externalMachine: configuredMachine.name },
      balance: { status: "settled" },
    });

    await configureOtherMachines([]);
    const replay = await request("POST", path, body);
    expect(replay.status).toBe(200);
    expect(replay.json.payment).toEqual(withoutRefundNeeds(paid.json.payment));
    expect(await paymentRows(billId)).toHaveLength(1);
  });

  it("takes a card on the practice simulator, charging it with the outcome the operator chose", async () => {
    const billId = await bill120();
    const card = {
      kind: "contribution",
      amount: "40.00",
      method: "card",
      entry: "reader",
      applied: "40.00",
      tip: "0.00",
    } as const;

    const declined = await request("POST", `/api/working-orders/${billId}/payments`, {
      ...card,
      submissionId: randomUUID(),
      simulationOutcome: "declined",
    });
    const captured = await request("POST", `/api/working-orders/${billId}/payments`, {
      ...card,
      submissionId: randomUUID(),
      simulationOutcome: "captured",
    });

    expect(declined.json).toMatchObject({ outcome: "declined", payment: { state: "failed" } });
    expect(captured.json).toMatchObject({
      outcome: "received",
      balance: { received: "40.00", outstanding: "80.00" },
    });
    const provided = await inTx((tx) =>
      tx
        .select({ state: payments.state, provider: payments.provider })
        .from(payments)
        .where(eq(payments.workingOrderId, billId)),
    );
    expect(provided.map((row) => row.state).sort()).toEqual(["captured", "failed"]);
    expect(new Set(provided.map((row) => row.provider))).toEqual(new Set(["simulator"]));
  });

  it("settles a captured whole-bill reader payment when the till retries before the recovery pass", async () => {
    const billId = await bill120();
    expect((await request("POST", `/api/working-orders/${billId}/place`, {})).status).toBe(200);
    const path = `/api/working-orders/${billId}/payments`;
    const body = {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "card",
      entry: "reader",
      applied: "120.00",
      tip: "0.00",
      simulationOutcome: "attempting",
    };
    const first = await request("POST", path, body);
    expect(first.json).toMatchObject({ outcome: "timeout", balance: { reserved: "120.00" } });
    await inTx(async (tx) => {
      const [attempt] = await tx.select().from(payments).where(eq(payments.workingOrderId, billId));
      await captureAttempting(tx, {
        provider: "simulator",
        paymentRef: attempt!.paymentRef,
        externalRef: attempt!.paymentRef,
        settledAt: clock.now().instant,
      });
    });

    const replay = await request("POST", path, body);
    expect(replay.status).toBe(200);
    expect(replay.json).toMatchObject({
      outcome: "received",
      payment: { id: (first.json.payment as { id: string }).id },
      balance: { status: "settled", received: "120.00", reserved: "0.00" },
      invoice: { total: "120.00" },
    });
    expect(
      await inTx((tx) => tx.select().from(payments).where(eq(payments.workingOrderId, billId))),
    ).toHaveLength(1);
  });

  it("refuses a tip with the venue's tips off, showing what can be charged, and writes nothing", async () => {
    await setTipsForTest(suite.db, false);
    const billId = await bill120();

    const refused = await pay(billId, {
      kind: "contribution",
      amount: "40.00",
      method: "card",
      entry: "manual",
      addedTip: "10.00",
      applied: "40.00",
      tip: "10.00",
    });

    expect(refused.status).toBe(422);
    expect(refused.json).toMatchObject({
      code: "bill.tip_not_allowed",
      params: { workingOrderId: billId, chargeable: "40.00" },
    });
    expect(await paymentRows(billId)).toEqual([]);
  });

  it("refuses a tip on a cash payment, storing nothing and opening no drawer, though card takes it", async () => {
    await setTipsForTest(suite.db, true);
    onTestFinished(() => setTipsForTest(suite.db, false));
    const billId = await bill120();
    const jobsBefore = drawerJobCount();
    const body = {
      kind: "contribution",
      amount: "40.00",
      addedTip: "1.00",
      applied: "40.00",
      tip: "1.00",
    } as const;

    const refused = await pay(billId, { ...body, method: "cash", tendered: "50.00" });

    expect(refused).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "addedTip" } },
    });
    expect(await paymentRows(billId)).toEqual([]);
    expect(drawerJobCount()).toBe(jobsBefore);

    const card = await pay(billId, { ...body, method: "card", entry: "manual" });

    expect(card.status).toBe(200);
    expect(await paymentRows(billId)).toMatchObject([{ method: "card", tip: 100 }]);
  });

  it("refuses a tip on a cash payment of the whole bill, issuing no invoice, though card takes it", async () => {
    await setTipsForTest(suite.db, true);
    onTestFinished(() => setTipsForTest(suite.db, false));
    const billId = await bill120();
    const jobsBefore = drawerJobCount();
    const whole = { kind: "contribution", amount: "120.00", applied: "120.00" } as const;

    for (const tip of ["0.00", "5.00"]) {
      const refused = await pay(billId, {
        ...whole,
        method: "cash",
        tendered: "150.00",
        addedTip: "5.00",
        tip,
      });

      expect(refused).toEqual({
        status: 400,
        json: { code: "management.request_invalid", params: { field: "addedTip" } },
      });
    }
    expect(await paymentRows(billId)).toEqual([]);
    expect(drawerJobCount()).toBe(jobsBefore);
    expect(await saleOf(billId)).toEqual([]);
    expect(fiscalRecordCount(billId)).toBe(0);

    const card = await pay(billId, {
      ...whole,
      method: "card",
      entry: "manual",
      addedTip: "5.00",
      tip: "5.00",
    });

    expect(card).toMatchObject({ status: 200, json: { invoice: { total: "120.00" } } });
    expect(await paymentRows(billId)).toMatchObject([{ method: "card", tip: 500 }]);
    expect(fiscalRecordCount(billId)).toBe(1);
  });

  it("refuses a tip in the preview with the venue's tips off, showing what can be charged", async () => {
    const billId = await bill120();

    const refused = await request("POST", `/api/working-orders/${billId}/payments/preview`, {
      kind: "contribution",
      amount: "40.00",
      method: "card",
      addedTip: "10.00",
    });

    expect(refused.status).toBe(422);
    expect(refused.json).toMatchObject({
      code: "bill.tip_not_allowed",
      params: { workingOrderId: billId, chargeable: "40.00" },
    });
  });

  it("refuses an allocation other than the one the operator saw, with the new one, and writes nothing", async () => {
    const billId = await tabWith("Steak");

    const refused = await contribute(billId, "30.00");

    expect(refused.status).toBe(409);
    expect(refused.json).toMatchObject({
      code: "bill.allocation_changed",
      params: {
        workingOrderId: billId,
        preview: { kind: "allocated", applied: "25.00", change: "5.00" },
      },
    });
    expect(await paymentRows(billId)).toEqual([]);
  });

  it("refuses a payment of a bill with nothing on it", async () => {
    const billId = await inTx(async (tx) => {
      const table = await createTable(tx, {
        label: `M-${randomUUID().slice(0, 8)}`,
        zoneId: venue.offers.zoneId,
      });
      return (await openPartyTab(tx, venue.cfg, { tableId: table.id })).tabId;
    });

    const refused = await contribute(billId, "5.00");

    expect(refused.status).toBe(409);
    expect(refused.json).toMatchObject({
      code: "bill.nothing_outstanding",
      params: { workingOrderId: billId },
    });
    expect(await statusOf(billId)).toBe("open");
    expect(await paymentRows(billId)).toEqual([]);
    expect(fiscalRecordCount(billId)).toBe(0);
    expect(suite.db.all(sql`select id from sales where working_order_id = ${billId}`)).toEqual([]);
  });

  it("previews without writing anything", async () => {
    const billId = await bill120();

    const preview = await request("POST", `/api/working-orders/${billId}/payments/preview`, {
      kind: "contribution",
      amount: "150.00",
      method: "cash",
      tendered: "150.00",
    });

    expect(preview.status).toBe(200);
    expect(preview.json).toMatchObject({
      kind: "allocated",
      applied: "120.00",
      tip: "0.00",
      change: "30.00",
    });
    expect(await paymentRows(billId)).toEqual([]);
  });

  it.each([
    ["cash", { method: "cash", tendered: "50.00" }, {}],
    ["a hand-keyed card", { method: "card" }, { entry: "manual" }],
    ["a reader card", { method: "card" }, { entry: "reader", simulationOutcome: "captured" }],
  ] as const)(
    "refuses a preview for %s while the department has no operation description, as the payment",
    async (_, ask, entry) => {
      const billId = await tabWith("Cake");
      const held = await inTx((tx) =>
        tx
          .select({ id: departments.id, operationDescription: departments.operationDescription })
          .from(departments),
      );
      await inTx((tx) => tx.update(departments).set({ operationDescription: null }));
      try {
        const shown = await request("POST", `/api/working-orders/${billId}/payments/preview`, {
          kind: "share",
          shareOf: 1,
          ...ask,
        });
        const paid = await request("POST", `/api/working-orders/${billId}/payments`, {
          submissionId: randomUUID(),
          kind: "share",
          shareOf: 1,
          ...ask,
          ...entry,
          applied: "18.00",
          tip: "0.00",
        });

        expect(shown).toMatchObject({
          status: 400,
          json: { code: "department.operation_description_required" },
        });
        expect(paid).toEqual(shown);
        expect(await paymentRows(billId)).toEqual([]);
      } finally {
        await inTx(async (tx) => {
          for (const { id, operationDescription } of held)
            await tx
              .update(departments)
              .set({ operationDescription })
              .where(eq(departments.id, id));
        });
      }
    },
  );

  it("refuses a malformed amount by the field it names", async () => {
    const billId = await bill120();

    const refused = await contribute(billId, "5.001");

    expect(refused.status).toBe(400);
    expect(refused.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "amount" },
    });
  });

  it("refuses a malformed payment by the field it names, taking nothing", async () => {
    const billId = await bill120();
    const share = { kind: "share", shareOf: 1, method: "card", applied: "120.00", tip: "0.00" };
    const cases: [string, object, string][] = [
      ["payments", { noReceiptRequest: "yes" }, "noReceiptRequest"],
      ["payments", { ownReceipt: "yes" }, "ownReceipt"],
      ["payments", { basket: { lines: [] }, shareOf: 2 }, "kind"],
      ["payments", { basket: { lines: "Cake" } }, "lines"],
      ["payments", { basket: { lines: [], kitchenNote: 7 } }, "kitchenNote"],
      ["payments", { basket: { lines: [], label: 7 } }, "label"],
      ["booking-payments", { advanceSaleId: "deposit" }, "advanceSaleId"],
      ["booking-payments", { advanceSaleId: randomUUID(), keepDifference: 1 }, "keepDifference"],
    ];
    for (const [route, change, field] of cases) {
      const body = { submissionId: randomUUID(), entry: "manual", ...share, ...change };
      const refused = await request("POST", `/api/working-orders/${billId}/${route}`, body);
      const json = { code: "management.request_invalid", params: { field } };
      expect.soft(refused, field).toMatchObject({ status: 400, json });
    }
    expect(await paymentRows(billId)).toEqual([]);
  });

  it.each(["06.05", "00.50"])(
    "refuses the amount %s, with a leading zero, by the field it names, writing nothing",
    async (amount) => {
      const billId = await bill120();

      const refused = await contribute(billId, amount);

      expect(refused.status).toBe(400);
      expect(refused.json).toMatchObject({
        code: "management.request_invalid",
        params: { field: "amount" },
      });
      expect(await paymentRows(billId)).toEqual([]);
    },
  );

  it("takes an amount under one euro written with its single leading zero", async () => {
    const billId = await bill120();

    const taken = await contribute(billId, "0.50");

    expect(taken.status).toBe(200);
    expect(await paymentRows(billId)).toHaveLength(1);
  });
});

describe("equal shares (design §8 test 4)", () => {
  it("takes €100.01 as €33.34, €33.34 and €33.33, and the third share issues the invoice", async () => {
    const billId = await tabWith("Seafood platter");
    const taken: string[] = [];
    let last: Record<string, unknown> = {};

    for (const shareOf of [3, 2, 1]) {
      const preview = await request("POST", `/api/working-orders/${billId}/payments/preview`, {
        kind: "share",
        shareOf,
        method: "cash",
        tendered: "50.00",
      });
      const applied = preview.json.applied as string;
      const paid = await pay(billId, {
        kind: "share",
        shareOf,
        method: "cash",
        tendered: "50.00",
        applied,
        tip: "0.00",
      });
      expect(paid.status).toBe(200);
      taken.push((paid.json.payment as { applied: string }).applied);
      last = paid.json;
    }

    expect(taken).toEqual(["33.34", "33.34", "33.33"]);
    expect(last.invoice).toMatchObject({ total: "100.01" });
    const [sale] = await saleOf(billId);
    expect(sale!.total).toBe(10001);
    expect((await tendersOf(sale!.id)).map((t) => t.amount).sort()).toEqual([3333, 3334, 3334]);
    expect(await statusOf(billId)).toBe("settled");
  });
});

describe("a held dish paid for on a bill of its own", () => {
  it("takes an item payment for a held line that has not gone to the kitchen", async () => {
    const table = await inTx((tx) =>
      createTable(tx, {
        label: `M-${randomUUID().slice(0, 8)}`,
        zoneId: venue.offers.zoneId,
      }),
    );
    const seated = await request("POST", `/api/tables/${table.id}/seat`, {});
    const {
      tabId: billId,
      partyId,
      revision,
    } = seated.json as { tabId: string; partyId: string; revision: number };
    const round = await request("POST", `/api/parties/${partyId}/groups`, {
      submissionId: randomUUID(),
      expectedPartyRevision: revision,
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      groups: [
        { lines: [{ menuItemId: offer("Paella"), quantity: "1" }], release: "fire" },
        { lines: [{ menuItemId: offer("Cake"), quantity: "1" }], release: "hold" },
      ],
    });
    expect(round.status).toBe(200);
    const lines = await request("GET", `/api/working-orders/${billId}/lines`);
    const tabLines = lines.json.lines as {
      lineNo: number;
      firedAt: string | null;
      sentAt: string | null;
      name: string;
    }[];
    const held = tabLines.find((line) => line.name === "Cake")!;
    expect(held.firedAt).toBeNull();
    expect(held.sentAt).toBeNull();
    expect(tabLines.find((line) => line.name === "Paella")!.sentAt).not.toBeNull();

    const paid = await payForDish(partyId, billId, held.lineNo, "18.00");

    expect(paid.status).toBe(200);
    expect(paid.json.payment).toMatchObject({
      outcome: "received",
      invoice: { total: "18.00" },
    });
    expect(await lineTotals(paid.json.billId as string)).toEqual(["18.00"]);
    expect(await lineTotals(billId)).toEqual(["35.00"]);
    const groups = await request("GET", `/api/parties/${partyId}/groups`);
    expect(
      (groups.json.groups as { state: string; summary: string }[]).map(({ state, summary }) => ({
        state,
        summary,
      })),
    ).toEqual([
      { state: "fired", summary: "Paella" },
      { state: "held", summary: "Cake" },
    ]);
  });

  it("sends a held dish one guest paid for to the kitchen when it is fired, and charges it to nobody else", async () => {
    const table = await inTx((tx) =>
      createTable(tx, {
        label: `M-${randomUUID().slice(0, 8)}`,
        zoneId: venue.offers.zoneId,
      }),
    );
    const seated = await request("POST", `/api/tables/${table.id}/seat`, {});
    const {
      tabId: billId,
      partyId,
      revision,
    } = seated.json as { tabId: string; partyId: string; revision: number };
    const round = await request("POST", `/api/parties/${partyId}/groups`, {
      submissionId: randomUUID(),
      expectedPartyRevision: revision,
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      groups: [
        { lines: [{ menuItemId: offer("Paella"), quantity: "1" }], release: "fire" },
        { lines: [{ menuItemId: offer("Cake"), quantity: "1" }], release: "hold" },
      ],
    });
    expect(round.status).toBe(200);
    const tabLines = await request("GET", `/api/working-orders/${billId}/lines`);
    const cake = (tabLines.json.lines as { lineNo: number; name: string }[]).find(
      (line) => line.name === "Cake",
    )!;
    const leaving = await payForDish(partyId, billId, cake.lineNo, "18.00");
    expect(leaving.status).toBe(200);
    expect(leaving.json.payment).toMatchObject({
      outcome: "received",
      invoice: { total: "18.00" },
    });
    const groups = await request("GET", `/api/parties/${partyId}/groups`);
    const held = (groups.json.groups as { id: string; state: string }[]).find(
      (group) => group.state === "held",
    )!;

    const fired = await request("POST", `/api/parties/${partyId}/groups/${held.id}/fire`, {
      submissionId: randomUUID(),
      expectedPartyRevision: groups.json.revision,
    });
    const rest = await request("POST", `/api/working-orders/${billId}/payments/preview`, {
      kind: "share",
      shareOf: 1,
      method: "card",
    });

    expect(fired.status).toBe(200);
    const [sent] = await inTx((tx) =>
      tx
        .select({
          name: workingOrderLines.name,
          sentAt: workingOrderLines.sentAt,
          firedAt: ticketItems.firedAt,
          state: ticketItems.state,
        })
        .from(workingOrderLines)
        .innerJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
        .where(eq(workingOrderLines.workingOrderId, leaving.json.billId as string)),
    );
    expect(sent).toMatchObject({ name: "Cake", state: "queued" });
    expect(sent!.sentAt).not.toBeNull();
    expect(sent!.firedAt).not.toBeNull();
    expect((await balance(billId)).json).toMatchObject({
      total: "35.00",
      received: "0.00",
      outstanding: "35.00",
    });
    expect(rest.json).toMatchObject({ kind: "allocated", applied: "35.00", tip: "0.00" });
  });
});

describe("a split after a contribution (design §8 test 6, §4.2)", () => {
  it("invoices the €30.00 split at once, and the original for €90.00 once its €40.00 is paid", async () => {
    const billId = await bill120();
    expect((await contribute(billId, "50.00")).status).toBe(200);

    const split = await splitOff(billId, [4, 5]);
    expect(split.status).toBe(200);
    const checkId = split.json.billId as string;

    const checkPaid = await contribute(checkId, "30.00");
    expect(checkPaid.json).toMatchObject({ invoice: { total: "30.00" } });
    expect(fiscalRecordCount(checkId)).toBe(1);

    expect((await balance(billId)).json).toMatchObject({
      total: "90.00",
      received: "50.00",
      outstanding: "40.00",
    });
    expect(await saleOf(billId)).toEqual([]);

    const rest = await contribute(billId, "40.00");
    expect(rest.json).toMatchObject({ invoice: { total: "90.00" } });
    const [sale] = await saleOf(billId);
    const filed = await tendersOf(sale!.id);
    expect(filed.map((t) => t.amount).sort()).toEqual([4000, 5000]);
    expect(filed.every((t) => t.billPaymentId !== null)).toBe(true);
  });

  it("a split leaving the source overpaid carries the dishes but keeps its contribution", async () => {
    const billId = await bill120();
    expect((await contribute(billId, "100.00")).status).toBe(200);

    const split = await splitOff(billId, [1]);

    expect(split.status).toBe(200);
    expect(await lineTotals(split.json.billId as string)).toEqual(["35.00"]);
    expect(await lineTotals(billId)).toHaveLength(4);
    expect((await balance(billId)).json).toMatchObject({
      status: "open",
      total: "85.00",
      received: "100.00",
      overpaid: "15.00",
    });
    expect(fiscalRecordCount(billId)).toBe(0);
  });
});

describe("the invoice at full payment (design §8 test 8)", () => {
  it("issues a moved bill with the destination department header and receipt mode", async () => {
    const billId = await tabWith("Salad");
    const destination = await inTx(async (tx) => {
      const department = await createDepartment(tx, {
        name: `Destination ${randomUUID()}`,
        tradingName: "New dining room",
        orderStart: "table",
      });
      await seedDepartmentReceipt(tx, department.id, { operationDescription: "Restaurant" });
      const zone = await createServiceZone(tx, {
        name: `Zone ${randomUUID()}`,
        departmentId: department.id,
      });
      const table = await createTable(tx, {
        label: `D-${randomUUID().slice(0, 8)}`,
        zoneId: zone.id,
      });
      return { departmentId: department.id, tableId: table.id };
    });

    const moved = await request("POST", `/api/bills/${billId}/move`, {
      to: { tableId: destination.tableId },
      expectedPartyRevision: await partyRevisionOf(billId),
      expectedEdits: [await inTx((tx) => readBillEditState(tx, billId))],
      otherPartyId: null,
    });
    expect(moved.status).toBe(200);
    const paid = await contribute(billId, "12.00");
    expect(paid.status).toBe(200);
    expect(paid.json.invoice).toMatchObject({
      receiptHeader: { tradingName: "New dining room", printTradingName: true },
    });
    const [sale] = await saleOf(billId);
    const [snapshot] = suite.db.all<{
      department_id: string;
      trading_name: string;
    }>(
      sql`select receipt_department_id as department_id, receipt_trading_name as trading_name from sales where id = ${sale!.id}`,
    );
    expect(snapshot).toEqual({
      department_id: destination.departmentId,
      trading_name: "New dining room",
    });
    expect(
      suite.db.all<{ count: number }>(sql`
        select count(*) as count from print_jobs where sale_id = ${sale!.id}`)[0]!.count,
    ).toBe(0);
  });

  it("uses the bill's department for a receipt while retaining each line's original department", async () => {
    const billId = await tabWith("Salad");
    const [original] = suite.db.all<{ department_id: string }>(sql`
      select offer_department_id as department_id from working_order_lines l
      where l.working_order_id = ${billId}`);
    const destination = await inTx(async (tx) => {
      const department = await createDepartment(tx, {
        name: `Destination ${randomUUID()}`,
        tradingName: "New table",
        orderStart: "table",
      });
      const zone = await createServiceZone(tx, {
        name: `Zone ${randomUUID()}`,
        departmentId: department.id,
      });
      const offers = await offerProducts(tx, {
        zone: { zoneId: zone.id },
        orderStart: "table",
      });
      const table = await createTable(tx, {
        label: `D-${randomUUID().slice(0, 8)}`,
        zoneId: zone.id,
      });
      return {
        departmentId: department.id,
        tableId: table.id,
        beerOfferId: offers.offerFor(venue.productIds.get("Beer")!),
      };
    });

    const moved = await request("POST", `/api/bills/${billId}/move`, {
      to: { tableId: destination.tableId },
      expectedPartyRevision: await partyRevisionOf(billId),
      expectedEdits: [await inTx((tx) => readBillEditState(tx, billId))],
      otherPartyId: null,
    });
    expect(moved.status).toBe(200);
    const [party] = suite.db.all<{ party_id: string }>(sql`
      select party_id from working_orders where id = ${billId}`);
    const added = await request("POST", `/api/parties/${party!.party_id}/groups`, {
      submissionId: randomUUID(),
      expectedPartyRevision: await partyRevisionOf(billId),
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      groups: [
        { lines: [{ menuItemId: destination.beerOfferId, quantity: "1" }], release: "fire" },
      ],
    });
    expect(added.status).toBe(200);
    expect(original!.department_id).not.toBe(destination.departmentId);

    const paid = await contribute(billId, "15.00");
    expect(paid.status).toBe(200);
    const lineDepartments = suite.db.all<{ department_id: string }>(sql`
      select l.offer_department_id as department_id from working_order_lines l
      where l.working_order_id = ${billId} order by l.line_no`);
    expect(lineDepartments).toEqual([
      { department_id: original!.department_id },
      { department_id: destination.departmentId },
    ]);
    expect(paid.json.invoice).toMatchObject({
      receiptHeader: { tradingName: "New table", printTradingName: true },
    });
    const [sale] = await saleOf(billId);
    expect(
      suite.db.all<{ department_id: string }>(sql`
      select receipt_department_id as department_id from sales where id = ${sale!.id}`),
    ).toEqual([{ department_id: destination.departmentId }]);
  });

  it("keeps the bill department's trading name on its issued receipt", async () => {
    const billId = await tabWith("Salad");
    const [previous] = suite.db.all<{ trading_name: string }>(sql`
      select trading_name from departments
      where id = (select department_id from floor_zones where id = ${venue.offers.zoneId})`);
    await suite.db.execute(sql`
      update departments set trading_name = 'Blue terrace'
      where id = (select department_id from floor_zones where id = ${venue.offers.zoneId})`);
    try {
      const paid = await contribute(billId, "12.00");
      expect(paid.status).toBe(200);
      expect(paid.json.invoice).toMatchObject({
        receiptHeader: { tradingName: "Blue terrace", printTradingName: true },
      });
      const [sale] = await saleOf(billId);
      const [snapshot] = suite.db.all<{ trading_name: string }>(sql`
        select receipt_trading_name as trading_name from sales where id = ${sale!.id}`);
      expect(snapshot).toEqual({ trading_name: "Blue terrace" });
    } finally {
      await suite.db.execute(sql`
        update departments set trading_name = ${previous!.trading_name}
        where id = (select department_id from floor_zones where id = ${venue.offers.zoneId})`);
    }
  });

  it("reprints the bill's issued trading name after the department changes", async () => {
    const billId = await tabWith("Salad");
    const [profile] = suite.db.all<{ id: string; capabilities: string }>(sql`
      select p.id, p.capabilities from device_profiles p
      join devices d on d.device_profile_id = p.id where d.id = ${venue.deviceId}`);
    const [department] = suite.db.all<{ id: string; trading_name: string }>(sql`
      select id, trading_name from departments
      where id = (select department_id from floor_zones where id = ${venue.offers.zoneId})`);
    const [policy] = suite.db.all<{ print_trading_name: number }>(sql`
      select print_trading_name from departments
      where id = ${department!.id}`);
    await suite.db.execute(sql`
      update departments set trading_name = 'Blue terrace' where id = ${department!.id}`);
    try {
      expect((await contribute(billId, "12.00")).status).toBe(200);
      await printSaleReceipt(
        { db: suite.db, backend },
        { ...venue.cfg, origin: deviceOrigin(venue.deviceId) },
        billId,
        "original",
      );
      const [sale] = await saleOf(billId);
      const [snapshot] = suite.db.all<{
        department_id: string;
        trading_name: string;
        print_trading_name: number;
      }>(sql`select receipt_department_id as department_id, receipt_trading_name as trading_name, receipt_prints_trading_name as print_trading_name
             from sales where id = ${sale!.id}`);
      expect(snapshot).toEqual({
        department_id: department!.id,
        trading_name: "Blue terrace",
        print_trading_name: 1,
      });

      await suite.db.execute(sql`
        update departments set trading_name = 'New name' where id = ${department!.id}`);
      await suite.db.execute(sql`
        update departments set print_trading_name = 0
        where id = ${department!.id}`);
      await suite.db.execute(sql`
        update device_profiles set capabilities = ${JSON.stringify([
          ...JSON.parse(profile!.capabilities),
          "print-receipt",
        ])} where id = ${profile!.id}`);
      const before = suite.db.all<{ count: number }>(sql`
        select count(*) as count from drawer_opens`)[0]!.count;
      const printed = await request("POST", `/api/sales/${billId}/reprint`);
      expect(printed.status).toBe(200);
      const jobs = await inTx((tx) =>
        tx
          .select({ payload: printJobs.payload })
          .from(printJobs)
          .where(and(eq(printJobs.saleId, sale!.id), eq(printJobs.kind, "document"))),
      );
      expect(jobs).toHaveLength(2);
      const paper = jobs.map((job) => printedLines(job.payload).join("\n"));
      for (const copy of paper) {
        expect(copy).toContain("Blue terrace");
        expect(copy).toContain("Accounts SL");
        expect(copy).not.toContain("New name");
      }
      expect(paper.some((copy) => copy.includes("DUPLICADO"))).toBe(true);
      expect(fiscalRecordCount(billId)).toBe(1);
      expect(
        suite.db.all<{ count: number }>(sql`
        select count(*) as count from drawer_opens`)[0]!.count,
      ).toBe(before);
    } finally {
      await suite.db.execute(sql`
        update departments set trading_name = ${department!.trading_name} where id = ${department!.id}`);
      await suite.db.execute(sql`
        update departments set print_trading_name = ${policy!.print_trading_name}
        where id = ${department!.id}`);
      await suite.db.execute(sql`
        update device_profiles set capabilities = ${profile!.capabilities} where id = ${profile!.id}`);
    }
  });

  it.each(["F1", "F2"] as const)(
    "changes another box's %s invoice choice here, and files the bill on this box's series and SIF",
    async (invoiceType) => {
      const billId = await tabWith("Steak");
      await inTx(async (tx) => {
        const nodeId = await seedNode(tx);
        await tx.update(workingOrders).set({ nodeId }).where(eq(workingOrders.id, billId));
      });
      const before = await inTx((tx) =>
        tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
      );
      const changed = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
        revision: before[0]!.revision,
        invoiceType,
        recipient:
          invoiceType === "F2"
            ? null
            : {
                taxId: "B12345674",
                legalName: "Customer SL",
                address: "2 Main Street, 28013 Madrid, Madrid",
                countryCode: "ES",
              },
      });
      expect(changed).toEqual({ status: 200, json: { revision: before[0]!.revision + 1 } });
      const [after] = await inTx((tx) =>
        tx
          .select({
            nodeId: workingOrders.nodeId,
            invoiceType: workingOrders.invoiceType,
            recipientTaxId: workingOrders.recipientTaxId,
            revision: workingOrders.revision,
          })
          .from(workingOrders)
          .where(eq(workingOrders.id, billId)),
      );
      expect(after).toEqual({
        nodeId: before[0]!.nodeId,
        invoiceType,
        recipientTaxId: invoiceType === "F1" ? "B12345674" : null,
        revision: before[0]!.revision + 1,
      });

      const paid = await contribute(billId, "25.00");
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      const filed = await inTx(async (tx) => {
        const saleRows = await tx
          .select({
            id: sales.id,
            nodeId: sales.nodeId,
            seriesNode: invoiceSeries.nodeId,
            seriesPurpose: invoiceSeries.purpose,
          })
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
      expect(here).not.toBe(before[0]!.nodeId);
      expect(filed.saleRows).toEqual([
        {
          id: expect.any(String),
          nodeId: here,
          seriesNode: here,
          seriesPurpose: invoiceType === "F1" ? "full" : "standard",
        },
      ]);
      expect(filed.records).toEqual([{ nodeId: here, sifNode: here }]);
    },
  );

  it("forwards a printed-original delivery choice through the invoice-choice route", async () => {
    const billId = await tabWith("Steak");
    const [before] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    const saved = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
      revision: before!.revision,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Customer SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
      delivery: { medium: "receipt" },
    });
    expect(saved).toEqual({ status: 200, json: { revision: before!.revision + 1 } });
    const [after] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(after!.invoiceDelivery).toEqual({ medium: "receipt", deviceId: venue.deviceId });
    const read = await venue.app.request(`/api/parties/${after!.partyId}/bills`, {
      headers: { cookie: venue.cookie },
    });
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          workingOrderId: billId,
          invoiceDelivery: { medium: "receipt", deviceId: venue.deviceId },
        }),
      ]),
    );
  });

  it("refuses an explicitly null delivery choice over HTTP without advancing the bill", async () => {
    const billId = await tabWith("Steak");
    const [before] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(
      await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
        revision: before!.revision,
        invoiceType: "F2",
        recipient: null,
        delivery: null,
      }),
    ).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "delivery" } },
    });
    const [after] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(after).toEqual(before);
  });

  /** Lists the page printer on the till's profile as its default. */
  async function listOnTill(pagePrinterId: string): Promise<void> {
    await inTx((tx) =>
      listInvoicePrinter(tx, {
        profileId: venue.profileId,
        pagePrinterId,
        isDefault: true,
      }),
    );
  }

  async function unlistFromTill(): Promise<void> {
    await inTx((tx) =>
      tx
        .update(deviceProfiles)
        .set({ printerLists: sql`json_remove(${deviceProfiles.printerLists}, '$.invoice')` })
        .where(eq(deviceProfiles.id, venue.profileId)),
    );
  }

  it.each(["active", "disabled", "missing"] as const)(
    "stages only the active A4 printer over HTTP: %s",
    async (kind) => {
      const billId = await tabWith("Steak");
      const [before] = await inTx((tx) =>
        tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
      );
      const pagePrinterId = randomUUID();
      await unlistFromTill();
      if (kind !== "missing") {
        await inTx((tx) =>
          insertA4Printer(tx, {
            id: pagePrinterId,
            name: "Office",
            host: pagePrinterId,
            active: kind !== "disabled",
          }),
        );
        await listOnTill(pagePrinterId);
      }
      const response = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
        revision: before!.revision,
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName: "Customer SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
        delivery: { medium: "a4", pagePrinterId },
      });
      const [saved] = await inTx((tx) =>
        tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
      );
      if (kind === "active") {
        expect(response).toEqual({ status: 200, json: { revision: before!.revision + 1 } });
        expect(saved!.invoiceDelivery).toEqual({
          medium: "a4",
          pagePrinterId,
          personId: venue.staffId,
          deviceId: venue.deviceId,
        });
      } else {
        expect(response).toEqual({
          status: 409,
          json: { code: "invoice_delivery.printer_invalid", params: {} },
        });
        expect(saved).toEqual(before);
      }
    },
  );

  describe("the device's invoice printer", () => {
    async function pagePrinter(values: {
      name: string;
      active?: boolean;
      onTill?: boolean;
    }): Promise<string> {
      const id = randomUUID();
      await inTx((tx) =>
        insertA4Printer(tx, { id, name: values.name, host: id, active: values.active ?? true }),
      );
      if (values.onTill) await listOnTill(id);
      return id;
    }

    beforeEach(async () => {
      await inTx((tx) => tx.update(printers).set({ active: false }).where(eq(printers.kind, "a4")));
      await unlistFromTill();
      suite.db.run(sql`update devices set invoice_printer_id = null where id = ${venue.deviceId}`);
    });

    /** The options for a bill; by default one the till has not saved yet. An answer names the
     * asking device, which is checked here and left out of what is returned. */
    async function options(query = `orderId=${randomUUID()}`, cookie?: string) {
      const answer = await request(
        "GET",
        `/api/invoice-delivery-options?${query}`,
        undefined,
        cookie,
      );
      if (answer.status !== 200) return answer;
      const { deviceId, ...json } = answer.json;
      expect(deviceId).toBe(
        cookie === venue.handheldCookie ? venue.handheldDeviceId : venue.deviceId,
      );
      return { ...answer, json };
    }
    const noEmail = { emailAvailable: false, emailNeedsReceiptContact: false };

    it("answers no invoice printer when the device's profile lists none, or only a disabled one", async () => {
      await pagePrinter({ name: "Office" });
      expect(await options()).toEqual({
        status: 200,
        json: { printers: [], ...noEmail },
      });
      await pagePrinter({ name: "Back office", active: false, onTill: true });
      expect(await options()).toEqual({
        status: 200,
        json: { printers: [], ...noEmail },
      });
    });

    it("answers the device's active A4 invoice printer by id and name", async () => {
      await pagePrinter({ name: "Office" });
      const id = await pagePrinter({ name: "Invoices", onTill: true });
      expect(await options()).toEqual({
        status: 200,
        json: {
          printers: [{ id, name: "Invoices", kind: "a4", own: "invoice" }],
          ...noEmail,
        },
      });
    });

    it("answers no own invoice printer while the device's invoice printer is a receipt printer, still lists the profile's A4, and answers the A4 printer it chooses instead", async () => {
      const receipt = await inTx((tx) =>
        createPrinter(tx, {
          name: "Bar",
          transport: "cloud_poll",
          pollId: `poll-${randomUUID()}`,
        }),
      );
      await inTx((tx) =>
        listInvoicePrinter(tx, {
          profileId: venue.profileId,
          printerId: receipt.id,
          isDefault: true,
        }),
      );
      const a4 = await pagePrinter({ name: "Invoices" });
      await inTx((tx) =>
        listInvoicePrinter(tx, { profileId: venue.profileId, pagePrinterId: a4, isDefault: false }),
      );
      expect(await options()).toEqual({
        status: 200,
        json: {
          printers: [{ id: a4, name: "Invoices", kind: "a4", own: null }],
          ...noEmail,
        },
      });
      suite.db.run(sql`update devices set invoice_printer_id = ${a4} where id = ${venue.deviceId}`);
      expect(await options()).toEqual({
        status: 200,
        json: {
          printers: [{ id: a4, name: "Invoices", kind: "a4", own: "invoice" }],
          ...noEmail,
        },
      });
    });

    it("answers every active A4 printer the device's profile lists, by name, and its own unlisted A4 invoice printer, marked", async () => {
      const office = await pagePrinter({ name: "Office", onTill: true });
      const annex = await pagePrinter({ name: "Annex" });
      await inTx((tx) =>
        listInvoicePrinter(tx, {
          profileId: venue.profileId,
          pagePrinterId: annex,
          isDefault: false,
        }),
      );
      const closet = await pagePrinter({ name: "Closet", active: false });
      await inTx((tx) =>
        listInvoicePrinter(tx, {
          profileId: venue.profileId,
          pagePrinterId: closet,
          isDefault: false,
        }),
      );
      const desk = await pagePrinter({ name: "Desk" });
      expect(await options()).toEqual({
        status: 200,
        json: {
          printers: [
            { id: annex, name: "Annex", kind: "a4", own: null },
            { id: office, name: "Office", kind: "a4", own: "invoice" },
          ],
          ...noEmail,
        },
      });
      suite.db.run(
        sql`update devices set invoice_printer_id = ${desk} where id = ${venue.deviceId}`,
      );
      expect(await options()).toEqual({
        status: 200,
        json: {
          printers: [
            { id: annex, name: "Annex", kind: "a4", own: null },
            { id: desk, name: "Desk", kind: "a4", own: "invoice" },
            { id: office, name: "Office", kind: "a4", own: null },
          ],
          ...noEmail,
        },
      });
    });

    it("answers the receipt printers a device that may print receipts may choose, by name, with its own receipt and invoice printers marked, and none to a device that may not", async () => {
      const receipt = (name: string) =>
        inTx((tx) =>
          createPrinter(tx, { name, transport: "cloud_poll", pollId: `poll-${randomUUID()}` }),
        );
      const bar = await receipt("Bar");
      const belt = await receipt("Belt");
      await suite.db
        .update(printers)
        .set({
          portable: true,
          heldByDeviceId: venue.handheldDeviceId,
          heldAt: new Date().toISOString(),
        })
        .where(eq(printers.id, belt.id));
      const kitchen = await receipt("Kitchen pass");
      const terrace = await receipt("Terrace");
      for (const id of [bar.id, belt.id])
        await inTx((tx) =>
          listInvoicePrinter(tx, { profileId: venue.profileId, printerId: id, isDefault: false }),
        );
      const office = await pagePrinter({ name: "Office", onTill: true });
      suite.db.run(
        sql`update devices set invoice_printer_id = ${kitchen.id}, receipt_printer_id = ${terrace.id} where id = ${venue.deviceId}`,
      );
      const [profile] = await suite.db
        .select({ capabilities: deviceProfiles.capabilities })
        .from(deviceProfiles)
        .where(eq(deviceProfiles.id, venue.profileId));
      try {
        expect(await options()).toEqual({
          status: 200,
          json: { printers: [{ id: office, name: "Office", kind: "a4", own: null }], ...noEmail },
        });
        await suite.db
          .update(deviceProfiles)
          .set({ capabilities: [...(profile!.capabilities as string[]), "print-receipt"] })
          .where(eq(deviceProfiles.id, venue.profileId));
        expect(await options()).toEqual({
          status: 200,
          json: {
            printers: [
              { id: bar.id, name: "Bar", kind: "receipt", own: null },
              { id: belt.id, name: "Belt", kind: "receipt", own: null },
              { id: kitchen.id, name: "Kitchen pass", kind: "receipt", own: "invoice" },
              { id: office, name: "Office", kind: "a4", own: null },
              { id: terrace.id, name: "Terrace", kind: "receipt", own: "receipt" },
            ],
            ...noEmail,
          },
        });
      } finally {
        await suite.db
          .update(deviceProfiles)
          .set({ capabilities: profile!.capabilities })
          .where(eq(deviceProfiles.id, venue.profileId));
        suite.db.run(
          sql`update devices set receipt_printer_id = ${venue.printerId} where id = ${venue.deviceId}`,
        );
        await suite.db
          .update(printers)
          .set({ active: false })
          .where(inArray(printers.id, [bar.id, belt.id, kitchen.id, terrace.id]));
      }
    });

    it("answers whether invoice email can be sent, as staging an email choice decides it", async () => {
      try {
        await withContact(async () => {
          for (const [onboardingIntent, devMode, emailAvailable] of [
            ["live", false, false],
            ["demo", false, true],
            ["live", true, true],
            ["prepare", false, false],
            ["prepare", true, true],
          ] as const) {
            invoiceMailMode = { onboardingIntent, devMode };
            expect(await options()).toEqual({
              status: 200,
              json: {
                printers: [],
                emailAvailable,
                emailNeedsReceiptContact: false,
              },
            });
          }
        });
      } finally {
        invoiceMailMode = { onboardingIntent: "live", devMode: false };
      }
    });

    it("answers that a receipt email is missing while mail is set up but neither the bill's department nor the default one has one", async () => {
      invoiceMailMode = { onboardingIntent: "demo", devMode: false };
      try {
        const billId = await tabWith("Steak");
        const departmentId = await inTx(async (tx) => {
          const department = await createDepartment(tx, {
            name: `Terrace ${randomUUID()}`,
            tradingName: "Terrace",
            orderStart: "table",
          });
          await tx
            .update(workingOrders)
            .set({ departmentId: department.id })
            .where(eq(workingOrders.id, billId));
          return department.id;
        });
        expect(await options(`orderId=${billId}`)).toEqual({
          status: 200,
          json: {
            printers: [],
            emailAvailable: false,
            emailNeedsReceiptContact: true,
          },
        });
        await inTx((tx) =>
          seedDepartmentReceipt(tx, departmentId, { email: "terrace@example.test" }),
        );
        expect(await options(`orderId=${billId}`)).toEqual({
          status: 200,
          json: {
            printers: [],
            emailAvailable: true,
            emailNeedsReceiptContact: false,
          },
        });
      } finally {
        invoiceMailMode = { onboardingIntent: "live", devMode: false };
      }
    });

    it("refuses a request that names no bill, or a malformed one", async () => {
      expect(await request("GET", "/api/invoice-delivery-options")).toEqual({
        status: 400,
        json: { code: "management.request_invalid", params: { field: "orderId" } },
      });
      expect(await options("orderId=not-a-bill")).toEqual({
        status: 404,
        json: { code: "working_order.not_found", params: { workingOrderId: "not-a-bill" } },
      });
    });

    it("judges a bill not saved yet by the department of the zone saving it would open it in", async () => {
      invoiceMailMode = { onboardingIntent: "demo", devMode: false };
      const deli = await inTx(async (tx) => {
        const department = await createDepartment(tx, {
          name: `Deli ${randomUUID()}`,
          tradingName: "Deli",
          orderStart: "counter",
        });
        await seedDepartmentReceipt(tx, department.id, { email: "deli@example.test" });
        const zone = await createServiceZone(tx, {
          name: `Deli counter ${randomUUID()}`,
          departmentId: department.id,
        });
        return { departmentId: department.id, zoneId: zone.id };
      });
      const withEmail = {
        printers: [],
        emailAvailable: true,
        emailNeedsReceiptContact: false,
      };
      const withoutEmail = {
        printers: [],
        emailAvailable: false,
        emailNeedsReceiptContact: true,
      };
      try {
        expect(await options(`orderId=${randomUUID()}&zoneId=${deli.zoneId}`)).toEqual({
          status: 200,
          json: withEmail,
        });
        expect(await options(`orderId=${randomUUID()}`, venue.handheldCookie)).toEqual({
          status: 200,
          json: withoutEmail,
        });
        await inTx((tx) =>
          setProfileServiceAccess(tx, venue.handheldProfileId, {
            departmentId: deli.departmentId,
            allowedZoneIds: null,
            startingZoneId: deli.zoneId,
          }),
        );
        expect(await options(`orderId=${randomUUID()}`, venue.handheldCookie)).toEqual({
          status: 200,
          json: withEmail,
        });
      } finally {
        invoiceMailMode = { onboardingIntent: "live", devMode: false };
        await inTx((tx) =>
          setProfileServiceAccess(tx, venue.handheldProfileId, {
            departmentId: null,
            allowedZoneIds: null,
            startingZoneId: null,
          }),
        );
      }
    });

    it("reads mail and the receipt contact as one state, never a change committed between them", async () => {
      const billId = await tabWith("Steak");
      const departmentId = await inTx(async (tx) => {
        const department = await createDepartment(tx, {
          name: `Patio ${randomUUID()}`,
          tradingName: "Patio",
          orderStart: "table",
        });
        await tx
          .update(workingOrders)
          .set({ departmentId: department.id })
          .where(eq(workingOrders.id, billId));
        return department.id;
      });
      await inTx((tx) => saveSmtpForTest(tx, invoiceMailRing, SMTP));
      let mailChecked!: () => void;
      const checked = new Promise<void>((resolve) => (mailChecked = resolve));
      let startedChange!: () => void;
      const changeStarted = new Promise<void>((resolve) => (startedChange = resolve));
      afterMailCheck = async () => {
        mailChecked();
        await changeStarted;
      };
      let change: Promise<void> | undefined;
      try {
        const answer = options(`orderId=${billId}`);
        await checked;
        // Mail is set up and the bill has no contact; the change removes mail and adds a contact.
        change = inTx(async (tx) => {
          await deleteCredential(tx, { personId: null, purpose: "email.smtp" });
          await seedDepartmentReceipt(tx, departmentId, { email: "patio@example.test" });
        });
        startedChange();
        expect(await answer).toEqual({
          status: 200,
          json: {
            printers: [],
            emailAvailable: false,
            emailNeedsReceiptContact: true,
          },
        });
      } finally {
        afterMailCheck = undefined;
        startedChange();
        await change;
        await inTx((tx) => deleteCredential(tx, { personId: null, purpose: "email.smtp" }));
      }
    });

    it("answers email unavailable beside the invoice printer when the mail server's credential cannot be read", async () => {
      const id = await pagePrinter({ name: "Invoices", onTill: true });
      try {
        await inTx((tx) => saveSmtpForTest(tx, unreadableMailRing, SMTP));
        quiet.mockClear();
        expect(await options()).toEqual({
          status: 200,
          json: {
            printers: [{ id, name: "Invoices", kind: "a4", own: "invoice" }],
            ...noEmail,
          },
        });
        expect(quiet.mock.calls).toEqual([
          [
            "warn",
            "invoice_delivery.email_check_failed",
            { errorCode: "credentials.key_version_unknown" },
          ],
        ]);
      } finally {
        await inTx((tx) => deleteCredential(tx, { personId: null, purpose: "email.smtp" }));
      }
    });

    it("refuses a caller with no session", async () => {
      await pagePrinter({ name: "Invoices", onTill: true });
      expect(await options(undefined, "")).toEqual({
        status: 401,
        json: { code: "session.required", params: {} },
      });
    });

    it("stages A4 only on the invoice printer, for the signed-in staff member", async () => {
      const billId = await tabWith("Steak");
      const office = await pagePrinter({ name: "Office" });
      const invoices = await pagePrinter({ name: "Invoices", onTill: true });
      const [before] = await inTx((tx) =>
        tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
      );
      const choice = (pagePrinterId: string) => ({
        revision: before!.revision,
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName: "Customer SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
        delivery: { medium: "a4", pagePrinterId, personId: "forged" },
        personId: "forged",
      });
      const path = `/api/working-orders/${billId}/invoice-choice`;
      expect(await request("PUT", path, choice(office))).toEqual({
        status: 409,
        json: { code: "invoice_delivery.printer_invalid", params: {} },
      });
      const [refused] = await inTx((tx) =>
        tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
      );
      expect(refused).toEqual(before);
      expect(await request("PUT", path, choice(invoices))).toEqual({
        status: 200,
        json: { revision: before!.revision + 1 },
      });
      const [saved] = await inTx((tx) =>
        tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
      );
      expect(saved!.invoiceDelivery).toEqual({
        medium: "a4",
        pagePrinterId: invoices,
        personId: venue.staffId,
        deviceId: venue.deviceId,
      });
      const read = await request("GET", `/api/parties/${saved!.partyId}/bills`);
      expect(read.status).toBe(200);
      const bills = read.json as unknown as { workingOrderId: string; invoiceDelivery?: unknown }[];
      expect(bills.find((row) => row.workingOrderId === billId)?.invoiceDelivery).toEqual({
        medium: "a4",
        pagePrinterId: invoices,
        deviceId: venue.deviceId,
      });
    });
  });

  describe("staged original delivery over HTTP", () => {
    beforeEach(() => {
      invoiceMailMode = { onboardingIntent: "live", devMode: false };
    });
    afterEach(() => {
      invoiceMailMode = { onboardingIntent: "live", devMode: false };
      vi.restoreAllMocks();
    });

    function emailChoice(revision: number) {
      return {
        revision,
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName: "Customer SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
        delivery: { medium: "email", recipient: " customer@example.test ", personId: "forged" },
        emailAvailable: true,
        personId: "forged",
        now: "1900-01-01",
      };
    }

    it.each([
      ["demo", false],
      ["prepare", true],
      ["live", true],
    ] as const)(
      "stages captured email in %s development=%s for the authenticated staff member",
      async (onboardingIntent, devMode) => {
        invoiceMailMode = { onboardingIntent, devMode };
        await withContact(async () => {
          const instant = new Date("2026-10-07T18:00:00Z");
          vi.spyOn(clock, "now").mockReturnValue({
            instant,
            offsetMinutes: 0,
            confident: true,
            confidence: "anchored",
            anchorAgeSeconds: 0,
          });
          const billId = await tabWith("Steak");
          const [before] = await inTx((tx) =>
            tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
          );
          expect(
            await request(
              "PUT",
              `/api/working-orders/${billId}/invoice-choice`,
              emailChoice(before!.revision),
            ),
          ).toEqual({ status: 200, json: { revision: before!.revision + 1 } });
          const [after] = await inTx((tx) =>
            tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
          );
          expect(after!.invoiceDelivery).toEqual({
            medium: "email",
            recipient: "customer@example.test",
            personId: venue.staffId,
          });
          expect(await paymentRows(billId)).toEqual([]);
        });
      },
    );

    it("ignores a consent key and reads the staged email back without its staff member", async () => {
      invoiceMailMode = { onboardingIntent: "demo", devMode: false };
      await withContact(async () => {
        const billId = await tabWith("Steak");
        const [before] = await inTx((tx) =>
          tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
        );
        expect(
          await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
            ...emailChoice(before!.revision),
            delivery: {
              medium: "email",
              recipient: " customer@example.test ",
              consent: { accepted: true, statementVersion: "invoice-email-v1" },
            },
          }),
        ).toEqual({ status: 200, json: { revision: before!.revision + 1 } });
        const [after] = await inTx((tx) =>
          tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
        );
        expect(after!.invoiceDelivery).toEqual({
          medium: "email",
          recipient: "customer@example.test",
          personId: venue.staffId,
        });
        const read = await venue.app.request(`/api/parties/${after!.partyId}/bills`, {
          headers: { cookie: venue.cookie },
        });
        expect(read.status).toBe(200);
        const bills = (await read.json()) as {
          workingOrderId: string;
          invoiceDelivery?: unknown;
        }[];
        expect(bills.find((row) => row.workingOrderId === billId)?.invoiceDelivery).toEqual({
          medium: "email",
          recipient: "customer@example.test",
        });
      });
    });

    it.each(["live", "prepare"] as const)(
      "refuses unconfigured %s invoice mail despite client-forged availability",
      async (onboardingIntent) => {
        invoiceMailMode = { onboardingIntent, devMode: false };
        await withContact(async () => {
          const billId = await tabWith("Steak");
          const [before] = await inTx((tx) =>
            tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
          );
          expect(
            await request(
              "PUT",
              `/api/working-orders/${billId}/invoice-choice`,
              emailChoice(before!.revision),
            ),
          ).toEqual({
            status: 409,
            json: { code: "invoice_delivery.email_unavailable", params: {} },
          });
          const [after] = await inTx((tx) =>
            tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
          );
          expect(after).toEqual(before);
        });
      },
    );

    it("refuses an email choice when the mail server's credential cannot be read", async () => {
      await withContact(async () => {
        try {
          await inTx((tx) => saveSmtpForTest(tx, unreadableMailRing, SMTP));
          const billId = await tabWith("Steak");
          const [before] = await inTx((tx) =>
            tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
          );
          expect(
            await request(
              "PUT",
              `/api/working-orders/${billId}/invoice-choice`,
              emailChoice(before!.revision),
            ),
          ).toEqual({
            status: 400,
            json: {
              code: "credentials.key_version_unknown",
              params: { purpose: "email.smtp", keyVersion: 99 },
            },
          });
          const [after] = await inTx((tx) =>
            tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
          );
          expect(after).toEqual(before);
        } finally {
          await inTx((tx) => deleteCredential(tx, { personId: null, purpose: "email.smtp" }));
        }
      });
    });

    it.each(["live", "prepare"] as const)(
      "reads current %s SMTP availability for each choice without restarting the API",
      async (onboardingIntent) => {
        invoiceMailMode = { onboardingIntent, devMode: false };
        await withContact(async () => {
          try {
            await inTx((tx) =>
              saveSmtpForTest(tx, invoiceMailRing, {
                url: "smtp://smtp.example.test:2525",
                from: "Venue <venue@example.test>",
              }),
            );
            const billId = await tabWith("Steak");
            const [before] = await inTx((tx) =>
              tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
            );
            expect(
              await request(
                "PUT",
                `/api/working-orders/${billId}/invoice-choice`,
                emailChoice(before!.revision),
              ),
            ).toEqual({ status: 200, json: { revision: before!.revision + 1 } });
            const [saved] = await inTx((tx) =>
              tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
            );
            expect(saved!.invoiceDelivery).toMatchObject({
              medium: "email",
              recipient: "customer@example.test",
              personId: venue.staffId,
            });
            await inTx((tx) => deleteCredential(tx, { personId: null, purpose: "email.smtp" }));
            expect(
              await request(
                "PUT",
                `/api/working-orders/${billId}/invoice-choice`,
                emailChoice(saved!.revision),
              ),
            ).toEqual({
              status: 409,
              json: { code: "invoice_delivery.email_unavailable", params: {} },
            });
            const [after] = await inTx((tx) =>
              tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
            );
            expect(after).toEqual(saved);
          } finally {
            await inTx((tx) => deleteCredential(tx, { personId: null, purpose: "email.smtp" }));
          }
        });
      },
    );
  });

  it("saves a requested F1 recipient on the bill under its revision before payment", async () => {
    const billId = await tabWith("Steak");
    const [before] = await inTx((tx) =>
      tx
        .select({ revision: workingOrders.revision })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId)),
    );

    const saved = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
      revision: before!.revision,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Customer SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });

    expect(saved).toEqual({ status: 200, json: { revision: before!.revision + 1 } });
    const [after] = await inTx((tx) =>
      tx
        .select({
          revision: workingOrders.revision,
          invoiceType: workingOrders.invoiceType,
          taxId: workingOrders.recipientTaxId,
          legalName: workingOrders.recipientLegalName,
          address: workingOrders.recipientAddress,
          countryCode: workingOrders.recipientCountryCode,
        })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId)),
    );
    expect(after).toEqual({
      revision: before!.revision + 1,
      invoiceType: "F1",
      taxId: "B12345674",
      legalName: "Customer SL",
      address: "2 Main Street, 28013 Madrid, Madrid",
      countryCode: "ES",
    });
    expect(await paymentRows(billId)).toEqual([]);
  });

  it("lets another till on this node save the bill's invoice choice", async () => {
    const billId = await tabWith("Steak");
    const saved = await request(
      "PUT",
      `/api/working-orders/${billId}/invoice-choice`,
      {
        revision: 0,
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName: "Customer SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      },
      venue.handheldCookie,
    );
    expect(saved).toEqual({ status: 200, json: { revision: 1 } });
    const [after] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(after).toMatchObject({
      nodeId: venue.cfg.nodeId,
      revision: 1,
      invoiceType: "F1",
      recipientTaxId: "B12345674",
      recipientLegalName: "Customer SL",
      recipientAddress: "2 Main Street, 28013 Madrid, Madrid",
      recipientCountryCode: "ES",
    });
    expect(await paymentRows(billId)).toEqual([]);
  });

  it("saves the validated Spanish tax ID and recipient text in canonical form", async () => {
    const billId = await tabWith("Steak");
    const saved = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: " b12345674 ",
        legalName: " Customer SL ",
        address: " 2 Main Street, 28013 Madrid, Madrid ",
        countryCode: "es",
      },
    });

    expect(saved.status).toBe(200);
    const [after] = await inTx((tx) =>
      tx
        .select({
          taxId: workingOrders.recipientTaxId,
          legalName: workingOrders.recipientLegalName,
          address: workingOrders.recipientAddress,
          countryCode: workingOrders.recipientCountryCode,
        })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId)),
    );
    expect(after).toEqual({
      taxId: "B12345674",
      legalName: "Customer SL",
      address: "2 Main Street, 28013 Madrid, Madrid",
      countryCode: "ES",
    });
  });

  it.each([
    "2 Main Street",
    "2 Main Street, 28013 Madrid",
    "2 Main Street, 28013 Madrid, ",
    "2 Main Street, Madrid, Madrid",
    ", 28013 Madrid, Madrid",
    "Main Street, , 28013 Madrid, Madrid",
  ])("refuses incomplete F1 postal address %s before changing the bill", async (address) => {
    const billId = await tabWith("Steak");

    const refused = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Customer SL",
        address,
        countryCode: "ES",
      },
    });

    expect(refused).toEqual({
      status: 400,
      json: { code: "invoice.recipient_invalid", params: { field: "address" } },
    });
    const [after] = await inTx((tx) =>
      tx
        .select({ revision: workingOrders.revision, invoiceType: workingOrders.invoiceType })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId)),
    );
    expect(after).toEqual({ revision: 0, invoiceType: "F2" });
  });

  it("saves a complete F1 postal address when the street itself contains a comma", async () => {
    const billId = await tabWith("Steak");
    const address = "Main Street, 2, 28013 Madrid, Madrid";

    const saved = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Customer SL",
        address,
        countryCode: "ES",
      },
    });

    expect(saved).toEqual({ status: 200, json: { revision: 1 } });
    const [after] = await inTx((tx) =>
      tx
        .select({ address: workingOrders.recipientAddress })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId)),
    );
    expect(after).toEqual({ address });
  });

  it("shows the saved invoice choice to another till reading the party's bills", async () => {
    const billId = await tabWith("Steak");
    const [row] = await inTx((tx) =>
      tx
        .select({ partyId: workingOrders.partyId, revision: workingOrders.revision })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId)),
    );
    const saved = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
      revision: row!.revision,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Customer SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    expect(saved.status).toBe(200);

    const copy = await request(
      "GET",
      `/api/parties/${row!.partyId}/bills`,
      undefined,
      venue.handheldCookie,
    );

    expect(copy.status).toBe(200);
    expect(copy.json).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          workingOrderId: billId,
          revision: 1,
          invoiceType: "F1",
          recipient: {
            taxId: "B12345674",
            legalName: "Customer SL",
            address: "2 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
        }),
      ]),
    );
  });

  it("refuses a stale invoice choice without replacing the saved recipient", async () => {
    const billId = await tabWith("Steak");
    const saved = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Customer SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    expect(saved).toEqual({ status: 200, json: { revision: 1 } });

    const refused = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Other customer SL",
        address: "3 New Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });

    expect(refused).toEqual({
      status: 409,
      json: {
        code: "working_order.out_of_date",
        params: { workingOrderId: billId, revision: 1 },
      },
    });
    const [after] = await inTx((tx) =>
      tx
        .select({
          revision: workingOrders.revision,
          legalName: workingOrders.recipientLegalName,
          address: workingOrders.recipientAddress,
        })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId)),
    );
    expect(after).toEqual({
      revision: 1,
      legalName: "Customer SL",
      address: "2 Main Street, 28013 Madrid, Madrid",
    });
  });

  it("refuses an invoice choice while a card payment is pending", async () => {
    const billId = await tabWith("Steak");
    const paymentId = await insertBillPayment(billId, {
      method: "card",
      tendered: null,
      state: "pending",
      receivedAt: null,
    });

    const refused = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Customer SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });

    expect(refused).toEqual({
      status: 409,
      json: { code: "order.payment_in_flight", params: { workingOrderId: billId } },
    });
    const [after] = await inTx((tx) =>
      tx
        .select({ revision: workingOrders.revision, invoiceType: workingOrders.invoiceType })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId)),
    );
    expect(after).toEqual({ revision: 0, invoiceType: "F2" });
    expect((await paymentRows(billId)).map((row) => ({ id: row.id, state: row.state }))).toEqual([
      { id: paymentId, state: "pending" },
    ]);
  });

  it.each([
    [
      "taxId",
      {
        taxId: "B12345678",
        legalName: "Customer SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    ],
    [
      "legalName",
      {
        taxId: "B12345674",
        legalName: " ",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    ],
    ["address", { taxId: "B12345674", legalName: "Customer SL", address: " ", countryCode: "ES" }],
  ] as const)("refuses an invalid F1 %s before saving a bill choice", async (field, recipient) => {
    const billId = await tabWith("Steak");
    const [before] = await inTx((tx) =>
      tx
        .select({ revision: workingOrders.revision })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId)),
    );

    const refused = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
      revision: before!.revision,
      invoiceType: "F1",
      recipient,
    });

    expect(refused).toEqual({
      status: 400,
      json: { code: "invoice.recipient_invalid", params: { field } },
    });
    const [after] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(after!.revision).toBe(before!.revision);
    expect(after!.invoiceType).toBe("F2");
  });

  it("refuses a recipient name beyond the fiscal limit before saving the invoice choice", async () => {
    const billId = await tabWith("Steak");
    const [before] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    const refused = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
      revision: before!.revision,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Á".repeat(121),
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });

    expect(refused).toEqual({
      status: 400,
      json: { code: "invoice.recipient_invalid", params: { field: "legalName" } },
    });
    const [after] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(after).toEqual(before);
    expect(await paymentRows(billId)).toEqual([]);
  });

  it.each(["Á".repeat(120), "𐐀".repeat(120)])(
    "saves a recipient name of 120 characters without counting UTF-16 units (%s)",
    async (legalName) => {
      const billId = await tabWith("Steak");
      const saved = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
        revision: 0,
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName: `  ${legalName}  `,
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      });

      expect(saved).toEqual({ status: 200, json: { revision: 1 } });
      const [after] = await inTx((tx) =>
        tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
      );
      expect(after!.recipientLegalName).toBe(legalName);
      expect(after!.invoiceType).toBe("F1");
    },
  );

  it("saves a Spanish identifier independently of a foreign postal country", async () => {
    const billId = await tabWith("Steak");
    const saved = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Customer SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "FR",
      },
    });

    expect(saved).toEqual({ status: 200, json: { revision: 1 } });
    const [after] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(after!.invoiceType).toBe("F1");
    expect(after!.recipientTaxId).toBe("B12345674");
    expect(after!.recipientCountryCode).toBe("FR");
  });

  it("refuses an unknown invoice type before changing the bill", async () => {
    const billId = await tabWith("Steak");
    const refused = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
      revision: 0,
      invoiceType: "R5",
      recipient: null,
    });

    expect(refused).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "invoiceType" } },
    });
    const [after] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(after!.invoiceType).toBe("F2");
  });

  it("refuses F1 without a recipient as a field error", async () => {
    const billId = await tabWith("Steak");
    const refused = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
      revision: 0,
      invoiceType: "F1",
    });

    expect(refused).toEqual({
      status: 400,
      json: { code: "invoice.recipient_invalid", params: { field: "taxId" } },
    });
    const [after] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(after!.invoiceType).toBe("F2");
  });

  it("refuses recipient details on a simplified invoice", async () => {
    const billId = await tabWith("Steak");
    const refused = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
      revision: 0,
      invoiceType: "F2",
      recipient: {
        taxId: "B12345674",
        legalName: "Customer SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });

    expect(refused).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "recipient" } },
    });
    const [after] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(after!.recipientTaxId).toBeNull();
    expect(after!.revision).toBe(0);
  });

  it("cannot downgrade a chosen F1 after a partial payment", async () => {
    const billId = await tabWith("Steak");
    expect((await contribute(billId, "5.00")).status).toBe(200);
    const chosen = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Customer SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    expect(chosen).toEqual({ status: 200, json: { revision: 1 } });

    const refused = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
      revision: 1,
      invoiceType: "F2",
      recipient: null,
    });

    expect(refused).toEqual({ status: 409, json: { code: "invoice.choice_locked", params: {} } });
    const [after] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(after!.invoiceType).toBe("F1");
    expect(after!.revision).toBe(1);
    expect(await paymentRows(billId)).toHaveLength(1);
  });

  it("issues a saved F1 bill offline when its cash payment completes", async () => {
    const offline = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    try {
      const billId = await tabWith("Steak");
      await inTx((tx) =>
        tx
          .update(workingOrders)
          .set({
            invoiceType: "F1",
            recipientTaxId: "B12345674",
            recipientLegalName: "Customer SL",
            recipientAddress: "2 Main Street, 28013 Madrid, Madrid",
            recipientCountryCode: "ES",
          })
          .where(eq(workingOrders.id, billId)),
      );

      const paid = await contribute(billId, "25.00");

      expect(paid.status).toBe(200);
      expect(paid.json).toMatchObject({ outcome: "received", invoice: { total: "25.00" } });
      expect(await paymentRows(billId)).toHaveLength(1);
      expect(await saleOf(billId)).toEqual([
        expect.objectContaining({ counterpartyTaxId: "B12345674", total: 2500 }),
      ]);
      expect(
        suite.db.all(sql`select tipo_factura from verifactu_records
      where sale_id = ${(await saleOf(billId))[0]!.id}`),
      ).toEqual([{ tipo_factura: "F1" }]);
    } finally {
      offline.mockRestore();
    }
  });

  it("files nothing while anything is outstanding, then exactly one record", async () => {
    const billId = await tabWith("Steak", "Cake");

    expect((await contribute(billId, "20.00")).json.invoice).toBeUndefined();
    expect(fiscalRecordCount(billId)).toBe(0);
    const last = await contribute(billId, "23.00");

    expect(last.json).toMatchObject({ outcome: "received", invoice: { total: "43.00" } });
    expect(fiscalRecordCount(billId)).toBe(1);
    const [sale] = await saleOf(billId);
    const filedLines = await inTx((tx) =>
      tx
        .select({ name: saleLines.name, vatRate: saleLines.vatRate })
        .from(saleLines)
        .where(eq(saleLines.saleId, sale!.id)),
    );
    expect(filedLines.map((line) => basisPointsToDecimal(line.vatRate))).toEqual([
      "10.00",
      "10.00",
    ]);
    expect(await statusOf(billId)).toBe("settled");
  });

  it("eaten in, files each line at the dine-in rate, whatever takeaway rate its product has when the last payment lands", async () => {
    const billId = await tabWith("Salad");
    expect((await contribute(billId, "5.00")).status).toBe(200);
    const saladId = venue.productIds.get("Salad")!;
    const ownRates = await inTx((tx) =>
      tx
        .select()
        .from(productTakeawayVatRates)
        .where(eq(productTakeawayVatRates.productId, saladId)),
    );
    await inTx((tx) => setTakeawayVatRate(tx, saladId, "21.00"));

    try {
      await contribute(billId, "7.00");
      const [sale] = await saleOf(billId);
      const [line] = await inTx((tx) =>
        tx
          .select({ vatRate: saleLines.vatRate, classification: saleLines.classification })
          .from(saleLines)
          .where(eq(saleLines.saleId, sale!.id)),
      );
      expect(basisPointsToDecimal(line!.vatRate)).toBe("10.00");
      expect(line!.classification).not.toBeNull();
    } finally {
      await inTx(async (tx) => {
        await tx
          .delete(productTakeawayVatRates)
          .where(eq(productTakeawayVatRates.productId, saladId));
        if (ownRates.length > 0) await tx.insert(productTakeawayVatRates).values(ownRates);
      });
    }
  });

  it("puts every payment on the ticket, each with its own change, and prints it once on request", async () => {
    const billId = await tabWith("Steak", "Cake");
    await pay(billId, {
      kind: "contribution",
      amount: "20.00",
      method: "cash",
      tendered: "50.00",
      applied: "20.00",
      tip: "0.00",
    });
    const receiptsBefore = suite.db.all<{ n: number }>(
      sql`select count(*) as n from print_jobs where printer_id = ${venue.printerId} and kind = 'document'`,
    )[0]!.n;

    const last = await pay(billId, {
      kind: "contribution",
      amount: "23.00",
      method: "card",
      entry: "manual",
      externalRef: "OP-1",
      applied: "23.00",
      tip: "0.00",
    });

    expect(last.json.invoice).toMatchObject({
      total: "43.00",
      payments: [
        { method: "cash", amount: "20.00", tip: "0.00", tendered: "50.00", change: "30.00" },
        { method: "card", amount: "23.00", tip: "0.00", reference: "OP-1" },
      ],
    });
    await printSaleReceipt(
      { db: suite.db, backend },
      { ...venue.cfg, origin: deviceOrigin(venue.deviceId) },
      billId,
      "original",
    );
    const receiptsAfter = suite.db.all<{ n: number }>(
      sql`select count(*) as n from print_jobs where printer_id = ${venue.printerId} and kind = 'document'`,
    )[0]!.n;
    expect(receiptsAfter - receiptsBefore).toBe(1);
    const [sale] = await saleOf(billId);
    const [cardRow] = await inTx((tx) =>
      tx
        .select({ saleId: payments.saleId })
        .from(payments)
        .where(eq(payments.workingOrderId, billId)),
    );
    expect(cardRow!.saleId).toBe(sale!.id);
  });

  it("leaves the bill open after a void that leaves it fully paid, and issues its invoice when it is closed", async () => {
    const billId = await tabWith("Steak", "Cake");
    expect((await contribute(billId, "25.00")).status).toBe(200);

    const voided = await cancelItemHttp(suite.db, venue.app, venue.cookie, billId, 2);

    await closedByButton(billId, voided);
    const [sale] = await saleOf(billId);
    expect(sale!.total).toBe(2500);
    expect(fiscalRecordCount(billId)).toBe(1);
  });

  it("saves a void that leaves the bill paid, and refuses the button product.unavailable, changing nothing, while an unsent line's product is archived", async () => {
    const billId = await tabWith("Steak", "Cake");
    expect((await contribute(billId, "25.00")).status).toBe(200);
    const steakId = venue.productIds.get("Steak")!;
    const snapshot = () => ({
      order: suite.db.all(sql`select * from working_orders where id = ${billId}`),
      lines: suite.db.all(
        sql`select * from working_order_lines where working_order_id = ${billId} order by line_no`,
      ),
      payments: suite.db.all(sql`select * from bill_payments where working_order_id = ${billId}`),
      adjustments: suite.db.all(sql`select * from adjustments where working_order_id = ${billId}`),
    });
    const { path, body } = await cancelItemRequest(suite.db, billId, 2);
    expect(snapshot().lines.map((line) => (line as { sent_at: unknown }).sent_at)).toEqual([
      null,
      null,
    ]);

    suite.db.run(sql`update products set active = 0 where id = ${steakId}`);
    try {
      await expectStillOpen({ db: suite.db }, billId, await request("POST", path, body));
      const before = snapshot();
      expect(before.lines).toHaveLength(1);

      const refused = await pressClose({ db: suite.db, app: venue.app }, venue.cookie, billId);

      expect(refused.status).toBe(409);
      expect(refused.json).toMatchObject({
        code: "product.unavailable",
        params: { productId: steakId },
      });
      expect(snapshot()).toEqual(before);
      expect(await statusOf(billId)).toBe("open");
      expect(await saleOf(billId)).toEqual([]);
      expect(fiscalRecordCount(billId)).toBe(0);
    } finally {
      suite.db.run(sql`update products set active = 1 where id = ${steakId}`);
    }
  });
});

describe("a line write that leaves the bill exactly paid (design §7)", () => {
  /** Issued once, and filed under the device that closed the bill. */
  async function expectInvoicedOnDevice(billId: string, totalCents: number): Promise<void> {
    expect(await statusOf(billId)).toBe("settled");
    expect(fiscalRecordCount(billId)).toBe(1);
    const [sale] = await saleOf(billId);
    expect(sale!.total).toBe(totalCents);
    expect(sale).toMatchObject({ source: "device", deviceId: venue.deviceId });
  }

  async function revisionOf(billId: string): Promise<number> {
    const lines = await request("GET", `/api/working-orders/${billId}/lines`);
    return lines.json.revision as number;
  }

  async function raiseLine(billId: string, lineNo: number, quantity: string): Promise<void> {
    const raised = await request("PUT", `/api/working-orders/${billId}/lines/${lineNo}`, {
      portionLineNos: [],
      revision: await revisionOf(billId),
      quantity,
    });
    expect(raised.status).toBe(200);
  }

  it("files on the device that asked, which is not the server's configured origin", () => {
    expect(venue.deviceId).not.toBe(venue.cfg.origin.deviceId);
  });

  it("leaves the bill open when a void leaves it exactly paid", async () => {
    const billId = await tabWith("Steak", "Cake");
    expect((await contribute(billId, "25.00")).status).toBe(200);

    const voided = await cancelItemHttp(suite.db, venue.app, venue.cookie, billId, 2);

    await closedByButton(billId, voided);
    await expectInvoicedOnDevice(billId, 2500);
  });

  it("leaves the bill open when a split leaves it exactly paid", async () => {
    const billId = await tabWith("Steak", "Cake");
    expect((await contribute(billId, "25.00")).status).toBe(200);

    const split = await splitOff(billId, [2]);

    await closedByButton(billId, split);
    await expectInvoicedOnDevice(billId, 2500);
  });

  it("leaves the bill open when a partial Cancel item leaves it exactly paid", async () => {
    const billId = await groupedTabWith("Steak", "Beer");
    await raiseLine(billId, 2, "2");
    expect((await contribute(billId, "28.00")).status).toBe(200);

    const edited = await cancelItemHttp(suite.db, venue.app, venue.cookie, billId, 2, "1");

    await closedByButton(billId, edited);
    await expectInvoicedOnDevice(billId, 2800);
  });

  it("leaves the bill open when saving the whole order leaves it exactly paid", async () => {
    const billId = await tabWith("Steak", "Cake");
    expect((await contribute(billId, "25.00")).status).toBe(200);
    const [steak] = await inTx((tx) =>
      tx
        .select({ id: workingOrderLines.id })
        .from(workingOrderLines)
        .where(and(eq(workingOrderLines.workingOrderId, billId), eq(workingOrderLines.lineNo, 1))),
    );

    const saved = await request("PUT", `/api/working-orders/${billId}`, {
      dining: "eat_in",
      lines: [{ workingOrderLineId: steak!.id, menuItemId: offer("Steak"), quantity: "1" }],
      revision: await revisionOf(billId),
    });

    await closedByButton(billId, saved);
    await expectInvoicedOnDevice(billId, 2500);
  });

  async function savedF1WithReceivedMoney(
    route: "void" | "split" | "partial cancel" | "held edit",
  ) {
    const billId =
      route === "partial cancel"
        ? await groupedTabWith("Steak", "Beer")
        : await tabWith("Steak", "Cake");
    if (route === "partial cancel") await raiseLine(billId, 2, "2");
    const amount = route === "partial cancel" ? 2800 : 2500;
    const choice = await request("PUT", `/api/working-orders/${billId}/invoice-choice`, {
      revision: await revisionOf(billId),
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Customer SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    expect(choice.status).toBe(200);
    const paymentId = await insertBillPayment(billId, { applied: amount, tendered: amount });
    return { billId, paymentId, amount };
  }

  async function reduceToReceivedMoney(
    billId: string,
    route: "void" | "split" | "partial cancel" | "held edit",
  ) {
    if (route === "void") {
      return cancelItemHttp(suite.db, venue.app, venue.cookie, billId, 2);
    }
    if (route === "split") return splitOff(billId, [2]);
    if (route === "partial cancel") {
      return cancelItemHttp(suite.db, venue.app, venue.cookie, billId, 2, "1");
    }
    const [steak] = await inTx((tx) =>
      tx
        .select({ id: workingOrderLines.id })
        .from(workingOrderLines)
        .where(and(eq(workingOrderLines.workingOrderId, billId), eq(workingOrderLines.lineNo, 1))),
    );
    return request("PUT", `/api/working-orders/${billId}`, {
      dining: "eat_in",
      lines: [{ workingOrderLineId: steak!.id, menuItemId: offer("Steak"), quantity: "1" }],
      revision: await revisionOf(billId),
    });
  }

  it.each(["void", "split", "partial cancel", "held edit"] as const)(
    "files saved F1 received money once when the bill a %s left exactly paid is closed",
    async (route) => {
      const { billId, paymentId, amount } = await savedF1WithReceivedMoney(route);
      const before = await paymentRows(billId);
      const seriesBefore = await inTx((tx) => tx.select(seriesWithNextNumber).from(invoiceSeries));

      const edited = await reduceToReceivedMoney(billId, route);

      expect(edited, JSON.stringify(edited)).toMatchObject({ status: 200 });
      await closedByButton(billId, edited);
      await expectInvoicedOnDevice(billId, amount);
      const [sale] = await saleOf(billId);
      expect(
        suite.db.all(sql`select tipo_factura from verifactu_records where sale_id = ${sale!.id}`),
      ).toEqual([{ tipo_factura: "F1" }]);
      expect(sale).toMatchObject({
        taxpayerDomicile: "Calle Fiscal 8, 28013 Madrid",
        counterpartyTaxId: "B12345674",
        counterpartyLegalName: "Customer SL",
        counterpartyAddress: "2 Main Street, 28013 Madrid, Madrid",
      });
      const seriesAfter = await inTx((tx) => tx.select(seriesWithNextNumber).from(invoiceSeries));
      const used = seriesAfter.find((series) => series.id === sale!.seriesId)!;
      expect(used.purpose).toBe("full");
      expect(used.nextNumber).toBe(
        seriesBefore.find((series) => series.id === used.id)!.nextNumber + 1,
      );
      expect(seriesAfter.filter((series) => series.id !== used.id)).toEqual(
        seriesBefore.filter((series) => series.id !== used.id),
      );
      expect(await paymentRows(billId)).toEqual(before);
      expect(await tendersOf(sale!.id)).toEqual([
        { method: "cash", amount, tip: 0, billPaymentId: paymentId },
      ]);
      if (route === "split") {
        const childId = edited.json.billId as string;
        const child = await inTx((tx) =>
          tx.select().from(workingOrders).where(eq(workingOrders.id, childId)),
        );
        expect(child[0]).toMatchObject({ status: "open", invoiceType: "F2", recipientTaxId: null });
        expect(await lineTotals(childId)).toEqual(["18.00"]);
        expect(await saleOf(childId)).toEqual([]);
      }
      const replay = await request("GET", `/api/sales/${billId}`);
      expect(replay.status).toBe(200);
      expect(replay.json).toMatchObject({
        invoiceType: "F1",
        total: route === "partial cancel" ? "28.00" : "25.00",
        recipient: { taxId: "B12345674", legalName: "Customer SL" },
      });
      expect(fiscalRecordCount(billId)).toBe(1);
      expect(await paymentRows(billId)).toEqual(before);
      expect(await inTx((tx) => tx.select(seriesWithNextNumber).from(invoiceSeries))).toEqual(
        seriesAfter,
      );
    },
  );

  it.each(["void", "split", "partial cancel", "held edit"] as const)(
    "files nothing for received F1 money a %s completes when the saved recipient is invalid",
    async (route) => {
      const { billId } = await savedF1WithReceivedMoney(route);
      await inTx((tx) =>
        tx
          .update(workingOrders)
          .set({ recipientAddress: "Madrid" })
          .where(eq(workingOrders.id, billId)),
      );
      const snapshot = () =>
        inTx(async (tx) => ({
          orders: await tx.select().from(workingOrders),
          parties: await tx.select().from(parties),
          adjustments: await tx.select().from(adjustments),
          lines: await tx.select().from(workingOrderLines),
          payments: await tx.select().from(billPayments),
          sales: await tx.select().from(sales),
          tenders: await tx.select().from(tenders),
          series: await tx.select(seriesWithNextNumber).from(invoiceSeries),
          jobs: await tx.select().from(printJobs),
        }));
      await expectStillOpen({ db: suite.db }, billId, await reduceToReceivedMoney(billId, route));
      const before = await snapshot();

      const refused = await pressClose({ db: suite.db, app: venue.app }, venue.cookie, billId);

      expect(refused).toEqual({
        status: 400,
        json: { code: "invoice.recipient_invalid", params: { field: "address" } },
      });
      expect(await snapshot()).toEqual(before);
      expect(fiscalRecordCount(billId)).toBe(0);
    },
  );

  it("a partial cancel can leave the bill overpaid without issuing an invoice", async () => {
    const billId = await tabWith("Paella", "Beer");
    await raiseLine(billId, 2, "3");
    expect((await contribute(billId, "42.00")).status).toBe(200);

    const cancelled = await cancelItemHttp(
      suite.db,
      venue.app,
      venue.cookie,
      billId,
      2,
      "1",
      await todayLine(suite, billId, 2),
    );

    expect(cancelled.status).toBe(200);
    expect((await balance(billId)).json).toMatchObject({
      status: "open",
      total: "41.00",
      received: "42.00",
      overpaid: "1.00",
    });
    expect(fiscalRecordCount(billId)).toBe(0);
  });

  it("keeps the venue's reason on replay of an overpaid refund", async () => {
    const billId = await tabWith("Paella", "Beer");
    await raiseLine(billId, 2, "3");
    const paymentId = paymentIdOf(await contribute(billId, "42.00"));
    await cancelItemHttp(
      suite.db,
      venue.app,
      venue.cookie,
      billId,
      2,
      "1",
      await todayLine(suite, billId, 2),
    );

    const ask = {
      submissionId: randomUUID(),
      appliedAmount: "1.00",
      tipAmount: "0.00",
      reason: "Overpaid",
      overpaid: true,
    } as const;
    expect(await refund(billId, paymentId, { ...ask, appliedAmount: "1.01" })).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid_changed", params: { workingOrderId: billId, overpaid: "1.00" } },
    });
    expect(await refundRows(paymentId)).toHaveLength(0);

    const first = await refund(billId, paymentId, ask);
    expect(first).toMatchObject({
      status: 200,
      json: { refund: { reason: "Pagado de más", state: "completed" } },
    });
    const replay = await refund(billId, paymentId, ask);
    expect(replay).toMatchObject({ status: 200, json: { refund: first.json.refund } });
    expect(await refund(billId, paymentId, { ...ask, overpaid: undefined })).toMatchObject({
      status: 409,
      json: { code: "submission.id_reused" },
    });
    expect(await refundRows(paymentId)).toHaveLength(1);
  });

  it("requires device proof to void a line of a bill with no payments", async () => {
    const billId = await tabWith("Steak", "Cake");
    const { path, body } = await cancelItemRequest(suite.db, billId, 2);
    const refused = await request("POST", path, body, venue.sessionCookie);
    expect(refused.status).toBe(401);
    expect(refused.json).toMatchObject({ code: "device.unauthorized" });
    expect(await lineTotals(billId)).toEqual(["25.00", "18.00"]);

    const voided = await request("POST", path, body);
    expect(voided.status).toBe(200);
    expect(await lineTotals(billId)).toEqual(["25.00"]);
  });

  it("refuses a void that would issue the invoice from a session whose device has been revoked, writing nothing", async () => {
    const billId = await tabWith("Steak", "Cake");
    expect((await contribute(billId, "25.00")).status).toBe(200);

    const refused = await cancelItemHttp(
      suite.db,
      venue.app,
      await revokedDeviceSessionCookie(suite.db, venue.staffId, "5555"),
      billId,
      2,
    );

    expect(refused.status).toBe(401);
    expect(refused.json).toMatchObject({ code: "device.unauthorized" });
    expect(await statusOf(billId)).toBe("open");
    expect(await lineTotals(billId)).toEqual(["25.00", "18.00"]);
    expect(fiscalRecordCount(billId)).toBe(0);
  });
});

describe("the bottle (design §8 test 9, §7)", () => {
  it("files one line of €30.00 and three tenders of €10.00", async () => {
    const tabId = await tabWith("Paella", "Wine bottle");
    const split = await splitOff(tabId, [2]);
    const bottleBill = split.json.billId as string;

    for (let i = 0; i < 3; i++) {
      expect((await contribute(bottleBill, "10.00")).status).toBe(200);
    }

    const [sale] = await saleOf(bottleBill);
    const filedLines = await inTx((tx) =>
      tx
        .select({ quantity: saleLines.quantity })
        .from(saleLines)
        .where(eq(saleLines.saleId, sale!.id)),
    );
    expect(filedLines.map((line) => thousandthsToDecimal(line.quantity))).toEqual(["1.000"]);
    expect(sale!.total).toBe(3000);
    expect((await tendersOf(sale!.id)).map((t) => t.amount)).toEqual([1000, 1000, 1000]);
  });
});

describe("a Disable committed after the session check", () => {
  it("refuses the payment session.required and writes no bill payment", async () => {
    const [own] = await inTx((tx) =>
      tx
        .select({ profileId: devices.deviceProfileId })
        .from(devices)
        .where(eq(devices.id, venue.deviceId)),
    );
    const device = await enrolDeviceForTest(suite.db, venue.cfg, {
      name: `Bar ${randomUUID()}`,
      profileId: own!.profileId,
    });
    const session = await inTx((tx) =>
      loginWithPin(tx, { deviceId: device.deviceId, personId: venue.staffId, pin: "5555" }),
    );
    const billId = await tabWith("Beer");
    let disabled = false;
    const racing = new Hono();
    racing.use("/api/working-orders/:id/payments", async (c, next) => {
      const parse = c.req.json.bind(c.req);
      c.req.json = async () => {
        await inTx((tx) => disableDevice(tx, device.deviceId));
        disabled = true;
        return parse();
      };
      await next();
    });
    racing.route("/", venue.app);

    const res = await racing.request(`/api/working-orders/${billId}/payments`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: `${SESSION_COOKIE}=${session.token}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`,
      },
      body: JSON.stringify({
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "3.00",
        method: "cash",
        tendered: "3.00",
        applied: "3.00",
        tip: "0.00",
      }),
    });

    expect(disabled).toBe(true);
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: { code: "session.required" } });
    expect(await paymentRows(billId)).toEqual([]);
    expect(await saleOf(billId)).toEqual([]);
  });
});

describe("retries and reused ids (plan D8, design §5.1)", () => {
  it("answers the same request sent twice with one payment and, once invoiced, one tender", async () => {
    const billId = await tabWith("Steak");
    const submissionId = randomUUID();

    const first = await contribute(billId, "25.00", submissionId);
    const again = await contribute(billId, "25.00", submissionId);

    expect(first.status).toBe(200);
    expect(again.status).toBe(200);
    expect(again.json).toMatchObject({
      outcome: "received",
      payment: { id: (first.json.payment as { id: string }).id },
      invoice: { total: "25.00" },
    });
    expect(await paymentRows(billId)).toHaveLength(1);
    const [sale] = await saleOf(billId);
    expect(await tendersOf(sale!.id)).toHaveLength(1);
    const opens = await inTx((tx) =>
      tx
        .select()
        .from(drawerOpens)
        .where(eq(drawerOpens.billPaymentId, (first.json.payment as { id: string }).id)),
    );
    expect(opens).toHaveLength(1);
  });

  it("answers the same request resent with its added tip spelled out", async () => {
    const billId = await tabWith("Paella", "Steak", "Cake");
    const submissionId = randomUUID();
    const body = {
      submissionId,
      kind: "contribution" as const,
      amount: "60.00",
      method: "card" as const,
      entry: "manual" as const,
      applied: "60.00",
      tip: "0.00",
    };
    const first = await pay(billId, body);
    expect(first.status).toBe(200);

    const again = await pay(billId, { ...body, addedTip: "0" });

    expect(again.status).toBe(200);
    expect(again.json).toMatchObject({ payment: { id: paymentIdOf(first) } });
    expect(await paymentRows(billId)).toHaveLength(1);
  });

  it("refuses the id resent with another amount, writing nothing", async () => {
    const billId = await bill120();
    const submissionId = randomUUID();
    expect((await contribute(billId, "20.00", submissionId)).status).toBe(200);

    const refused = await contribute(billId, "30.00", submissionId);

    expect(refused.status).toBe(409);
    expect(refused.json).toMatchObject({ code: "submission.id_reused", params: { submissionId } });
    expect(await paymentRows(billId)).toHaveLength(1);
    expect((await balance(billId)).json).toMatchObject({ received: "20.00" });
  });

  it("refuses a payment reusing the id of a refund on the same bill, writing nothing", async () => {
    const billId = await bill120();
    const paid = await contribute(billId, "20.00");
    const paymentId = (paid.json.payment as { id: string }).id;
    const refundId = randomUUID();
    await inTx((tx) =>
      tx.insert(refundTable).values({
        billPaymentId: paymentId,
        ...billRefundFields(tx, venue.cfg.nodeId, paymentId),
        submissionId: refundId,
        fingerprint: "f",
        appliedAmount: 500,
        reason: "error",
        authorizedBy: venue.adminId,
        requestedBy: venue.staffId,
        source: "device",
        deviceId: venue.deviceId,
        state: "completed",
        completedAt: new Date().toISOString(),
      }),
    );

    const refused = await contribute(billId, "5.00", refundId);

    expect(refused.status).toBe(409);
    expect(refused.json).toMatchObject({
      code: "submission.id_reused",
      params: { submissionId: refundId },
    });
    expect(await paymentRows(billId)).toHaveLength(1);
  });
});

describe("the single-payment routes on a bill holding bill payments (design §7)", () => {
  it("refuses abandoning or placing a bill holding money", async () => {
    const billId = await tabWith("Cake");
    expect((await contribute(billId, "5.00")).status).toBe(200);

    const abandoned = await request("DELETE", `/api/working-orders/${billId}`);
    const placed = await request("POST", `/api/working-orders/${billId}/place`);

    expect(abandoned.status).toBe(409);
    expect(abandoned.json).toMatchObject({ code: "bill.payments_received" });
    expect(placed.status).toBe(409);
    expect(placed.json).toMatchObject({ code: "bill.payments_received" });
    expect(await statusOf(billId)).toBe("open");
  });

  it("refuses merging a check holding money back into its tab", async () => {
    const tabId = await bill120();
    const split = await splitOff(tabId, [5]);
    const checkId = split.json.billId as string;
    expect((await contribute(checkId, "5.00")).status).toBe(200);

    const refused = await request(
      "POST",
      `/api/bills/${tabId}/merge`,
      await observedBillActionBody(suite.db, `/api/bills/${tabId}/merge`, {
        fromBillId: checkId,
        expectedPartyRevision: await partyRevisionOf(tabId),
      }),
    );

    expect(refused.status).toBe(409);
    expect(refused.json).toMatchObject({
      code: "bill.payments_received",
      params: { workingOrderId: checkId },
    });
    expect(await statusOf(checkId)).toBe("open");
    expect(await lineTotals(checkId)).toEqual(["18.00"]);
  });
});

interface RefundBody {
  submissionId?: string;
  appliedAmount: string;
  tipAmount: string;
  reason?: string;
  overpaid?: true;
  override?: { personId: string; pin: string };
  manualConfirmed?: boolean;
}

/** A refund of the payment, authorised by the admin's PIN unless the body says otherwise. */
function refund(billId: string, paymentId: string, body: RefundBody) {
  return request("POST", `/api/working-orders/${billId}/payments/${paymentId}/refunds`, {
    submissionId: randomUUID(),
    reason: "Customer requested it",
    override: { personId: venue.adminId, pin: "1234" },
    ...body,
  });
}

function paymentIdOf(paid: { json: Record<string, unknown> }): string {
  return (paid.json.payment as { id: string }).id;
}

async function refundRows(paymentId: string) {
  return inTx((tx) =>
    tx.select().from(refundTable).where(eq(refundTable.billPaymentId, paymentId)),
  );
}

async function refundDrawerOpens(paymentId: string) {
  return inTx((tx) =>
    tx
      .select()
      .from(drawerOpens)
      .where(and(eq(drawerOpens.billPaymentId, paymentId), eq(drawerOpens.reason, "bill_refund"))),
  );
}

function billPaymentCount(): number {
  return suite.db.all<{ n: number }>(sql`select count(*) as n from bill_payments`)[0]!.n;
}

function drawerJobCount(): number {
  return suite.db.all<{ n: number }>(
    sql`select count(*) as n from print_jobs where printer_id = ${venue.printerId} and kind = 'drawer'`,
  )[0]!.n;
}

async function signInWithoutPermissions() {
  return inTx(async (tx) => {
    const [runner] = await seedPersons(tx, {
      displayName: `Runner-${randomUUID().slice(0, 8)}`,
      pinHash: fixturePinHash("5555"),
    });
    const name = `Runner ${randomUUID().slice(0, 8)}`;
    const [role] = await tx
      .insert(roles)
      .values({ name, nameFolded: name.toLowerCase(), permissions: [] })
      .returning();
    await tx.delete(personRoles).where(eq(personRoles.personId, runner!.id));
    await tx.insert(personRoles).values({ personId: runner!.id, roleId: role!.id });
    return loginWithPin(tx, { deviceId: venue.deviceId, personId: runner!.id, pin: "5555" });
  });
}

/** A bill payment written straight to the table, for the states and tips no route here can make. */
async function insertBillPayment(
  billId: string,
  row: Partial<typeof billPayments.$inferInsert>,
): Promise<string> {
  const [inserted] = await inTx((tx) =>
    tx
      .insert(billPayments)
      .values({
        workingOrderId: billId,
        submissionId: randomUUID(),
        fingerprint: "f",
        kind: "contribution",
        method: "cash",
        applied: 1000,
        tip: 0,
        tendered: 1000,
        state: "received",
        receivedAt: new Date().toISOString(),
        requestedBy: venue.staffId,
        source: "device",
        deviceId: venue.deviceId,
        ...row,
      })
      .returning({ id: billPayments.id }),
  );
  return inserted!.id;
}

describe("the device a bill payment and its refund name", () => {
  it("records the payment under the device that took it, and the refund under the one that gave it back", async () => {
    const billId = await bill120();
    const paymentId = paymentIdOf(await contribute(billId, "50.00"));

    const refunded = await request(
      "POST",
      `/api/working-orders/${billId}/payments/${paymentId}/refunds`,
      {
        submissionId: randomUUID(),
        reason: "Overcharged",
        override: { personId: venue.adminId, pin: "1234" },
        appliedAmount: "20.00",
        tipAmount: "0.00",
      },
      venue.handheldCookie,
    );

    expect(refunded.status).toBe(200);
    expect(
      suite.db.all(sql`select source, device_id from bill_payments where id = ${paymentId}`),
    ).toEqual([{ source: "device", device_id: venue.deviceId }]);
    expect(
      suite.db.all(sql`select source, device_id from refunds where bill_payment_id = ${paymentId}`),
    ).toEqual([{ source: "device", device_id: venue.handheldDeviceId }]);
  });
});

describe("who can approve a refund (GET /api/refund-authorizers)", () => {
  async function addPerson(role: "staff" | "supervisor" | "manager", status = "active") {
    const [person] = await inTx((tx) =>
      seedPersons(tx, {
        displayName: `${role}-${randomUUID().slice(0, 8)}`,
        pinHash: fixturePinHash("5555"),
        role,
        status: status as "active" | "suspended",
      }),
    );
    return person!.id;
  }

  function idsOf(listed: { json: unknown }): string[] {
    return (listed.json as { personId: string }[]).map((person) => person.personId);
  }

  it("lists the active holders of the refund permission, and no one else, by id and name only", async () => {
    const supervisorId = await addPerson("supervisor");
    const staffId = await addPerson("staff");

    const listed = await request("GET", "/api/refund-authorizers");

    expect(listed.status).toBe(200);
    expect(idsOf(listed)).toEqual(expect.arrayContaining([venue.adminId, supervisorId]));
    expect(idsOf(listed)).not.toContain(staffId);
    expect(idsOf(listed)).not.toContain(venue.staffId);
    for (const person of listed.json as unknown as Record<string, unknown>[])
      expect(Object.keys(person)).toEqual(["personId", "displayName"]);
  });

  it("leaves a suspended holder out, as the drawer's list does", async () => {
    const suspendedId = await addPerson("manager", "suspended");

    const refunds = await request("GET", "/api/refund-authorizers");
    const drawer = await request("GET", "/api/drawer/authorizers");

    expect(idsOf(refunds)).not.toContain(suspendedId);
    expect(idsOf(drawer)).not.toContain(suspendedId);
  });

  it("answers a caller with no session, and one with no device, as the drawer's list does", async () => {
    for (const cookie of ["", venue.sessionCookie]) {
      const refunds = await request("GET", "/api/refund-authorizers", undefined, cookie);
      const drawer = await request("GET", "/api/drawer/authorizers", undefined, cookie);
      expect(refunds.status).toBe(drawer.status);
      if (drawer.status !== 200) expect(refunds.json).toEqual(drawer.json);
    }
    const anonymous = await request("GET", "/api/refund-authorizers", undefined, "");
    expect(anonymous).toMatchObject({ status: 401, json: { code: "session.required" } });
  });
});

describe("a bill refund (design §6)", () => {
  it("gives the money back with a manager's PIN, recording who asked, who authorised it and the till", async () => {
    const billId = await bill120();
    const paymentId = paymentIdOf(await contributeOnEarlierDay(billId, "50.00"));

    const refunded = await refund(billId, paymentId, {
      appliedAmount: "20.00",
      tipAmount: "0.00",
      reason: "Overcharged",
    });

    expect(refunded.status).toBe(200);
    expect(refunded.json).toMatchObject({
      refund: {
        paymentId,
        appliedAmount: "20.00",
        tipAmount: "0.00",
        reason: "Overcharged",
        state: "completed",
      },
      balance: { total: "120.00", received: "30.00", outstanding: "90.00" },
    });
    expect((refunded.json.balance as { payments: unknown[] }).payments).toMatchObject([
      { id: paymentId, refunds: [{ appliedAmount: "20.00", state: "completed" }] },
    ]);
    expect(await refundRows(paymentId)).toMatchObject([
      {
        appliedAmount: 2000,
        tipAmount: 0,
        state: "completed",
        requestedBy: venue.staffId,
        authorizedBy: venue.adminId,
        source: "device",
        deviceId: venue.deviceId,
      },
    ]);
    expect(await refundDrawerOpens(paymentId)).toMatchObject([
      {
        deviceId: venue.deviceId,
        personId: venue.staffId,
        authorizedBy: venue.adminId,
        viaOverride: true,
        saleId: null,
      },
    ]);
    expect(await saleOf(billId)).toEqual([]);
  });

  it("gives cash back on a handheld whose profile does not allow the drawer without opening it", async () => {
    const billId = await bill120();
    const paymentId = paymentIdOf(await contribute(billId, "50.00"));
    const before = drawerJobCount();

    const refunded = await request(
      "POST",
      `/api/working-orders/${billId}/payments/${paymentId}/refunds`,
      {
        submissionId: randomUUID(),
        reason: "Overcharged",
        override: { personId: venue.adminId, pin: "1234" },
        appliedAmount: "20.00",
        tipAmount: "0.00",
      },
      venue.handheldCookie,
    );

    expect(refunded.status).toBe(200);
    expect(await refundRows(paymentId)).toMatchObject([
      { state: "completed", source: "device", deviceId: venue.handheldDeviceId },
    ]);
    expect(await refundDrawerOpens(paymentId)).toEqual([]);
    expect(drawerJobCount()).toBe(before);
  });

  it("refuses an operator without the refund permission and no override, writing nothing", async () => {
    const billId = await bill120();
    const paymentId = paymentIdOf(await contributeOnEarlierDay(billId, "50.00"));

    const refused = await refund(billId, paymentId, {
      appliedAmount: "20.00",
      tipAmount: "0.00",
      override: undefined,
    });

    expect(refused.status).toBe(403);
    expect(refused.json).toMatchObject({
      code: "authorization.not_permitted",
      params: { permission: "sale.refund" },
    });
    expect(await refundRows(paymentId)).toEqual([]);
    expect(await refundDrawerOpens(paymentId)).toEqual([]);
  });

  it("refuses a wrong manager PIN, writing nothing", async () => {
    const billId = await bill120();
    const paymentId = paymentIdOf(await contributeOnEarlierDay(billId, "50.00"));

    const refused = await refund(billId, paymentId, {
      appliedAmount: "20.00",
      tipAmount: "0.00",
      override: { personId: venue.adminId, pin: "9999" },
    });

    expect(refused.status).toBe(401);
    expect(refused.json).toMatchObject({ code: "pin.invalid" });
    expect(await refundRows(paymentId)).toEqual([]);
  });

  it("refuses more than the payment can still give back, the applied money and the tip apart", async () => {
    const billId = await bill120();
    const paymentId = await insertBillPayment(billId, { applied: 1000, tip: 200, tendered: 1200 });
    const exceeds = (refundable: { applied: string; tip: string }) => ({
      code: "bill.refund_exceeds_payment",
      params: { paymentId, ...refundable },
    });

    const overApplied = await refund(billId, paymentId, {
      appliedAmount: "10.01",
      tipAmount: "0.00",
    });
    const tipWithPart = await refund(billId, paymentId, {
      appliedAmount: "5.00",
      tipAmount: "2.00",
    });
    const partOfTip = await refund(billId, paymentId, {
      appliedAmount: "10.00",
      tipAmount: "1.00",
    });
    expect(overApplied.status).toBe(422);
    expect(overApplied.json).toMatchObject(exceeds({ applied: "10.00", tip: "2.00" }));
    expect(tipWithPart.status).toBe(422);
    expect(tipWithPart.json).toMatchObject(exceeds({ applied: "10.00", tip: "2.00" }));
    expect(partOfTip.status).toBe(422);
    expect(partOfTip.json).toMatchObject(exceeds({ applied: "10.00", tip: "2.00" }));
    expect(await refundRows(paymentId)).toEqual([]);

    expect(
      (await refund(billId, paymentId, { appliedAmount: "4.00", tipAmount: "0.00" })).status,
    ).toBe(200);
    const overRest = await refund(billId, paymentId, { appliedAmount: "6.01", tipAmount: "0.00" });
    expect(overRest.status).toBe(422);
    expect(overRest.json).toMatchObject(exceeds({ applied: "6.00", tip: "2.00" }));
    const rest = await refund(billId, paymentId, { appliedAmount: "6.00", tipAmount: "2.00" });

    expect(rest.status).toBe(200);
    expect(rest.json).toMatchObject({ balance: { received: "0.00", tips: "0.00" } });
    const nothingLeft = await refund(billId, paymentId, {
      appliedAmount: "0.00",
      tipAmount: "0.01",
    });
    expect(nothingLeft.status).toBe(422);
    expect(nothingLeft.json).toMatchObject(exceeds({ applied: "0.00", tip: "0.00" }));
  });

  it("refuses a refund of a payment that took no money", async () => {
    const billId = await bill120();
    const paymentId = await insertBillPayment(billId, {
      method: "card",
      tendered: null,
      state: "failed",
      receivedAt: null,
      failedAt: new Date().toISOString(),
    });

    const refused = await refund(billId, paymentId, { appliedAmount: "1.00", tipAmount: "0.00" });

    expect(refused.status).toBe(422);
    expect(refused.json).toMatchObject({
      code: "bill.refund_exceeds_payment",
      params: { paymentId, applied: "0.00", tip: "0.00" },
    });
  });

  it("refunds a part payment of only a tip, tip only", async () => {
    const billId = await tabWith("Paella");
    const paymentId = await insertBillPayment(billId, {
      applied: 0,
      tip: 100,
      tendered: 100,
    });
    expect((await balance(billId)).json).toMatchObject({ received: "0.00", tips: "1.00" });

    const refunded = await refund(billId, paymentId, { appliedAmount: "0.00", tipAmount: "1.00" });

    expect(refunded.status).toBe(200);
    expect(refunded.json).toMatchObject({ balance: { received: "0.00", tips: "0.00" } });
  });

  it("refunds an earlier simulator payment after new collections switch providers", async () => {
    const billId = await bill120();
    const paid = await request("POST", `/api/working-orders/${billId}/payments`, {
      kind: "contribution",
      amount: "40.00",
      method: "card",
      entry: "reader",
      applied: "40.00",
      tip: "0.00",
      submissionId: randomUUID(),
      simulationOutcome: "captured",
    });
    expect(paid.status).toBe(200);
    const paymentId = paymentIdOf(paid);

    venue.useSimulator(false);
    try {
      const refunded = await refund(billId, paymentId, {
        appliedAmount: "10.00",
        tipAmount: "0.00",
      });
      expect(refunded.status).toBe(200);
      expect(refunded.json).toMatchObject({ refund: { paymentId, state: "completed" } });
    } finally {
      venue.useSimulator(true);
    }
  });

  it("refuses refunding a card charged on a terminal Waitron does not drive, writing nothing", async () => {
    const billId = await bill120();
    const paymentId = paymentIdOf(
      await pay(billId, {
        kind: "contribution",
        amount: "40.00",
        method: "card",
        entry: "manual",
        applied: "40.00",
        tip: "0.00",
      }),
    );

    const refused = await refund(billId, paymentId, { appliedAmount: "10.00", tipAmount: "0.00" });

    expect(refused.status).toBe(422);
    expect(refused.json).toMatchObject({
      code: "bill.refund_unsupported",
      params: { paymentId },
    });
    expect(await refundRows(paymentId)).toEqual([]);
  });

  it("records a manager-confirmed hand-keyed card refund completed in both payment ledgers", async () => {
    const billId = await bill120();
    const paymentId = paymentIdOf(
      await pay(billId, {
        kind: "contribution",
        amount: "40.00",
        method: "card",
        entry: "manual",
        externalRef: "OP-7781",
        applied: "40.00",
        tip: "0.00",
      }),
    );

    const confirmed = await refund(billId, paymentId, {
      appliedAmount: "10.00",
      tipAmount: "0.00",
      manualConfirmed: true,
    });

    expect(confirmed.status).toBe(200);
    expect(confirmed.json).toMatchObject({
      refund: { paymentId, state: "completed", appliedAmount: "10.00" },
      balance: { received: "30.00", outstanding: "90.00" },
    });
    expect(await refundRows(paymentId)).toMatchObject([
      {
        state: "completed",
        appliedAmount: 1000,
        requestedBy: venue.staffId,
        authorizedBy: venue.adminId,
        source: "device",
        deviceId: venue.deviceId,
      },
    ]);
    const [manual] = await inTx((tx) =>
      tx.select().from(payments).where(eq(payments.billPaymentId, paymentId)),
    );
    expect(manual).toMatchObject({ provider: "manual", state: "partially_refunded" });
    expect(
      suite.db.all(
        sql`select amount, state, authorized_by from payment_refunds where payment_id = ${manual!.id}`,
      ),
    ).toEqual([{ amount: 1000, state: "succeeded", authorized_by: venue.adminId }]);
    expect(await saleOf(billId)).toEqual([]);
  });

  it("requires the manager's PIN for a confirmed hand-keyed card refund", async () => {
    const billId = await bill120();
    const paymentId = paymentIdOf(
      await pay(billId, {
        kind: "contribution",
        amount: "40.00",
        method: "card",
        entry: "manual",
        applied: "40.00",
        tip: "0.00",
      }),
    );

    const refused = await refund(billId, paymentId, {
      appliedAmount: "10.00",
      tipAmount: "0.00",
      manualConfirmed: true,
      override: undefined,
    });

    expect(refused.status).toBe(403);
    expect(refused.json).toMatchObject({ code: "authorization.not_permitted" });
    expect(await refundRows(paymentId)).toEqual([]);
  });

  it("lets an operator with the cash permission confirm a standalone-terminal refund with no PIN", async () => {
    const billId = await bill120();
    const paymentId = paymentIdOf(
      await pay(billId, {
        kind: "contribution",
        amount: "40.00",
        method: "card",
        entry: "manual",
        applied: "40.00",
        tip: "0.00",
      }),
    );
    const adminSession = await inTx((tx) =>
      loginWithPin(tx, { deviceId: venue.deviceId, personId: venue.adminId, pin: "1234" }),
    );
    const deviceCookie = venue.cookie
      .split("; ")
      .find((part) => part.startsWith(`${DEVICE_COOKIE}=`));
    const adminCookie = `${SESSION_COOKIE}=${adminSession.token}; ${deviceCookie}`;

    const confirmed = await request(
      "POST",
      `/api/working-orders/${billId}/payments/${paymentId}/refunds`,
      {
        submissionId: randomUUID(),
        appliedAmount: "10.00",
        tipAmount: "0.00",
        reason: "Refunded on terminal",
        manualConfirmed: true,
      },
      adminCookie,
    );

    expect(confirmed.status).toBe(200);
    expect(await refundRows(paymentId)).toMatchObject([
      { manual: true, requestedBy: venue.adminId, authorizedBy: venue.adminId },
    ]);
  });

  it("refuses terminal confirmation by a wrong PIN or a person without refund permission", async () => {
    const billId = await bill120();
    const paymentId = paymentIdOf(
      await pay(billId, {
        kind: "contribution",
        amount: "40.00",
        method: "card",
        entry: "manual",
        applied: "40.00",
        tip: "0.00",
      }),
    );
    const ask = { appliedAmount: "10.00", tipAmount: "0.00", manualConfirmed: true };

    const wrongPin = await refund(billId, paymentId, {
      ...ask,
      override: { personId: venue.adminId, pin: "9999" },
    });
    const noPermission = await refund(billId, paymentId, {
      ...ask,
      override: { personId: venue.staffId, pin: "5555" },
    });

    expect(wrongPin.status).toBe(401);
    expect(wrongPin.json).toMatchObject({ code: "pin.invalid" });
    expect(noPermission.status).toBe(403);
    expect(noPermission.json).toMatchObject({
      code: "authorization.not_permitted",
      params: { permission: "sale.refund" },
    });
    expect(await refundRows(paymentId)).toEqual([]);
  });

  it("does not replay a confirmed terminal refund as an unconfirmed request", async () => {
    const billId = await bill120();
    const paymentId = paymentIdOf(
      await pay(billId, {
        kind: "contribution",
        amount: "40.00",
        method: "card",
        entry: "manual",
        applied: "40.00",
        tip: "0.00",
      }),
    );
    const submissionId = randomUUID();
    const ask = { submissionId, appliedAmount: "10.00", tipAmount: "0.00" };

    expect((await refund(billId, paymentId, { ...ask, manualConfirmed: true })).status).toBe(200);
    const replay = await refund(billId, paymentId, ask);

    expect(replay.status).toBe(409);
    expect(replay.json).toMatchObject({ code: "submission.id_reused", params: { submissionId } });
    expect(await refundRows(paymentId)).toHaveLength(1);
  });

  it("refuses a refund while a card payment on the bill is at the reader", async () => {
    const billId = await bill120();
    const paymentId = paymentIdOf(await contribute(billId, "50.00"));
    await insertBillPayment(billId, {
      method: "card",
      tendered: null,
      state: "pending",
      receivedAt: null,
    });

    const refused = await refund(billId, paymentId, { appliedAmount: "10.00", tipAmount: "0.00" });

    expect(refused.status).toBe(409);
    expect(refused.json).toMatchObject({
      code: "order.payment_in_flight",
      params: { workingOrderId: billId },
    });
    expect(await refundRows(paymentId)).toEqual([]);
  });

  it("refunds a payment once the bill is invoiced and settled through its tender, leaving the bill owing", async () => {
    const billId = await tabWith("Cake");
    const paymentId = paymentIdOf(await contribute(billId, "18.00"));
    expect(await statusOf(billId)).toBe("settled");

    const given = await refund(billId, paymentId, { appliedAmount: "5.00", tipAmount: "0.00" });

    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(given.json).toMatchObject({
      refund: { paymentId, state: "completed", appliedAmount: "5.00" },
      balance: { status: "settled", outstanding: "5.00" },
    });
    expect(await refundRows(paymentId)).toEqual([]);
    expect(
      await inTx(async (tx) =>
        tx.all(sql`select r.applied_amount as applied from refunds r
          join tenders t on t.id = r.tender_id where t.bill_payment_id = ${paymentId}`),
      ),
    ).toEqual([{ applied: 500 }]);
  });

  it("answers a payment the bill does not have as not found", async () => {
    const billId = await bill120();
    const otherBill = await bill120();
    const othersPayment = paymentIdOf(await contribute(otherBill, "10.00"));
    const unknown = randomUUID();

    const ofAnother = await refund(billId, othersPayment, {
      appliedAmount: "1.00",
      tipAmount: "0.00",
    });
    const missing = await refund(billId, unknown, { appliedAmount: "1.00", tipAmount: "0.00" });
    const malformed = await refund(billId, "nope", { appliedAmount: "1.00", tipAmount: "0.00" });

    expect(ofAnother.status).toBe(404);
    expect(ofAnother.json).toMatchObject({
      code: "bill.payment_not_found",
      params: { paymentId: othersPayment },
    });
    expect(missing.json).toMatchObject({
      code: "bill.payment_not_found",
      params: { paymentId: unknown },
    });
    expect(malformed.json).toMatchObject({ code: "bill.payment_not_found" });
    expect(await refundRows(othersPayment)).toEqual([]);
  });

  it("refuses a malformed refund by the field it names", async () => {
    const billId = await bill120();
    const paymentId = paymentIdOf(await contribute(billId, "50.00"));
    const path = `/api/working-orders/${billId}/payments/${paymentId}/refunds`;
    const good = {
      submissionId: randomUUID(),
      appliedAmount: "1.00",
      tipAmount: "0.00",
      reason: "Error",
    };

    const cases: [Record<string, unknown>, string][] = [
      [{ ...good, submissionId: "" }, "submissionId"],
      [{ ...good, appliedAmount: "1,00" }, "appliedAmount"],
      [{ ...good, tipAmount: undefined }, "tipAmount"],
      [{ ...good, appliedAmount: "0.00", tipAmount: "0.00" }, "appliedAmount"],
      [{ ...good, reason: "   " }, "reason"],
      [{ ...good, override: "1234" }, "override"],
      [{ ...good, manualConfirmed: null }, "manualConfirmed"],
      [{ ...good, overpaid: true, tipAmount: "0.01" }, "overpaid"],
      [{ ...good, overpaid: false }, "overpaid"],
      [{ ...good, keptTip: "yes" }, "keptTip"],
      [{ ...good, cashInstead: "yes" }, "cashInstead"],
      [{ ...good, outside: "yes" }, "outside"],
      [{ ...good, outside: true, split: "yes" }, "split"],
      [{ ...good, outside: true, split: true }, "split"],
      [{ ...good, outside: true, split: true, keptTip: true }, "split"],
      [{ ...good, outside: true, split: true, overpaid: true, tipAmount: "0.01" }, "split"],
      [{ ...good, outside: true, split: true, overpaid: true, keptTip: true }, "split"],
    ];
    for (const [body, field] of cases) {
      const refused = await request("POST", path, body);
      expect(refused.status, field).toBe(400);
      expect(refused.json, field).toMatchObject({
        code: "management.request_invalid",
        params: { field },
      });
    }
    expect(await refundRows(paymentId)).toEqual([]);
  });
});

describe("the limit on wrong refund PINs", () => {
  /** The till routes with a wrong-PIN limit on a clock the case moves. */
  function throttledApp() {
    const clockAt = { now: 1_000_000 };
    const app = new Hono();
    mountTillApi(
      app,
      {
        admission: testTradingAdmission(),
        db: suite.db,
        backend,
        clock,
        cfg: venue.cfg,
        secureCookies: false,
        venueLocale: LOCALE,
        cardProvider: new SimulatorPaymentProvider(suite.db),
        pinThrottle: createPinThrottle({ now: () => clockAt.now }),
      },
      quiet,
    );
    const refundOn = async (
      billId: string,
      paymentId: string,
      body: RefundBody,
      cookie = venue.cookie,
    ) => {
      const res = await app.request(`/api/working-orders/${billId}/payments/${paymentId}/refunds`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          submissionId: randomUUID(),
          reason: "Customer requested it",
          ...body,
        }),
      });
      const json = (await res.json()) as Record<string, unknown>;
      return { status: res.status, json: (json.error as Record<string, unknown>) ?? json };
    };
    const post = async (path: string, body: unknown, cookie = venue.cookie) => {
      const res = await app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify(body),
      });
      const text = await res.text();
      const json = (text === "" ? {} : JSON.parse(text)) as Record<string, unknown>;
      return { status: res.status, json: (json.error as Record<string, unknown>) ?? json };
    };
    return { clockAt, refundOn, post };
  }

  /** The staff session's device cookie alone, for signing in on that device. */
  const deviceCookie = () =>
    venue.cookie.split("; ").find((part) => part.startsWith(`${DEVICE_COOKIE}=`))!;

  /** The admin, who holds `sale.refund`, signed in on the staff session's device. */
  async function adminCookie(): Promise<string> {
    const adminSession = await inTx((tx) =>
      loginWithPin(tx, { deviceId: venue.deviceId, personId: venue.adminId, pin: "1234" }),
    );
    const deviceCookie = venue.cookie
      .split("; ")
      .find((part) => part.startsWith(`${DEVICE_COOKIE}=`));
    return `${SESSION_COOKIE}=${adminSession.token}; ${deviceCookie}`;
  }

  const ask = { appliedAmount: "1.00", tipAmount: "0.00" };
  const byAdmin = (pin: string) => ({ override: { personId: venue.adminId, pin } });

  it("after four wrong manager PINs even the right one is 429 pin.throttled and refunds nothing, until the wait is over", async () => {
    const { clockAt, refundOn } = throttledApp();
    const billId = await bill120();
    const paymentId = paymentIdOf(await contributeOnEarlierDay(billId, "50.00"));

    for (let i = 0; i < 4; i += 1) {
      const wrong = await refundOn(billId, paymentId, { ...ask, ...byAdmin("9999") });
      expect(wrong.status).toBe(401);
      expect(wrong.json).toMatchObject({ code: "pin.invalid" });
    }
    const throttled = await refundOn(billId, paymentId, { ...ask, ...byAdmin("1234") });

    expect(throttled.status).toBe(429);
    expect(throttled.json).toEqual({ code: "pin.throttled", params: { retryAfterSeconds: 2 } });
    expect(await refundRows(paymentId)).toEqual([]);
    expect(await refundDrawerOpens(paymentId)).toEqual([]);

    clockAt.now += 2_001;
    const refunded = await refundOn(billId, paymentId, { ...ask, ...byAdmin("1234") });
    expect(refunded.status).toBe(200);
    expect(await refundRows(paymentId)).toMatchObject([{ authorizedBy: venue.adminId }]);
  });

  it("limits the manager PIN that confirms a hand-keyed card refund", async () => {
    const { refundOn } = throttledApp();
    const billId = await bill120();
    const paymentId = paymentIdOf(
      await pay(billId, {
        kind: "contribution",
        amount: "40.00",
        method: "card",
        entry: "manual",
        applied: "40.00",
        tip: "0.00",
      }),
    );
    const confirmed = { ...ask, manualConfirmed: true };

    for (let i = 0; i < 4; i += 1) {
      const wrong = await refundOn(billId, paymentId, { ...confirmed, ...byAdmin("9999") });
      expect(wrong.status).toBe(401);
      expect(wrong.json).toMatchObject({ code: "pin.invalid" });
    }
    const throttled = await refundOn(billId, paymentId, { ...confirmed, ...byAdmin("1234") });

    expect(throttled.status).toBe(429);
    expect(throttled.json).toMatchObject({ code: "pin.throttled" });
    expect(await refundRows(paymentId)).toEqual([]);
  });

  it("a refund's wrong manager PINs count toward the same manager's drawer and adjustment approvals on that device", async () => {
    const { refundOn, post } = throttledApp();
    const billId = await bill120();
    const paymentId = paymentIdOf(await contributeOnEarlierDay(billId, "50.00"));
    const toAdjust = await tabWith("Paella");
    const reason = await inTx((tx) =>
      createAdjustmentReason(tx, {
        name: "Approval required",
        names: {},
        kind: "comp",
        actions: ["comp"],
        maxPercentBp: null,
        maxAmount: decimal("0"),
        noteRequired: false,
      }),
    );
    const [line] = await inTx((tx) =>
      tx
        .select({ id: workingOrderLines.id })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, toAdjust)),
    );
    const [order] = await inTx((tx) =>
      tx
        .select({ revision: workingOrders.revision })
        .from(workingOrders)
        .where(eq(workingOrders.id, toAdjust)),
    );

    // A runner on the same till, whose only role does not open the drawer, so the drawer asks
    // for the manager's PIN.
    const runnerSession = await signInWithoutPermissions();
    const runnerCookie = `${SESSION_COOKIE}=${runnerSession.token}; ${deviceCookie()}`;

    for (let i = 0; i < 4; i += 1) {
      const wrong = await refundOn(billId, paymentId, { ...ask, ...byAdmin("9999") });
      expect(wrong.status).toBe(401);
      expect(wrong.json).toMatchObject({ code: "pin.invalid" });
    }
    const drawer = await post("/api/drawer/open", byAdmin("1234"), runnerCookie);
    const adjustment = await post(`/api/working-orders/${toAdjust}/adjustments`, {
      submissionId: randomUUID(),
      expectedRevision: order!.revision,
      expectedEdit: await inTx((tx) => readBillEditState(tx, toAdjust)),
      lineId: line!.id,
      action: "comp",
      reasonId: reason.id,
      note: null,
      approver: { personId: venue.adminId, pin: "1234" },
    });

    expect(drawer.status).toBe(429);
    expect(drawer.json).toMatchObject({ code: "pin.throttled" });
    expect(adjustment.status).toBe(429);
    expect(adjustment.json).toMatchObject({ code: "pin.throttled" });
  });

  it("wrong refund PINs do not stop the manager signing in on that device, and wrong sign-in PINs do not limit the manager's refund approval", async () => {
    const { refundOn, post } = throttledApp();
    const billId = await bill120();
    const paymentId = paymentIdOf(await contributeOnEarlierDay(billId, "50.00"));
    const signIn = (pin: string) =>
      post("/api/session", { personId: venue.adminId, pin }, deviceCookie());

    for (let i = 0; i < 4; i += 1) {
      expect((await refundOn(billId, paymentId, { ...ask, ...byAdmin("9999") })).status).toBe(401);
    }
    expect((await signIn("1234")).status).toBe(200);
    const stillLimited = await refundOn(billId, paymentId, { ...ask, ...byAdmin("1234") });
    expect(stillLimited.status).toBe(429);
    expect(stillLimited.json).toMatchObject({ code: "pin.throttled" });

    const { refundOn: freshRefundOn, post: freshPost } = throttledApp();
    for (let i = 0; i < 4; i += 1) {
      const wrong = await freshPost(
        "/api/session",
        { personId: venue.adminId, pin: "9999" },
        deviceCookie(),
      );
      expect(wrong.status).toBe(401);
    }
    const signInLimited = await freshPost(
      "/api/session",
      { personId: venue.adminId, pin: "1234" },
      deviceCookie(),
    );
    expect(signInLimited.status).toBe(429);
    const refunded = await freshRefundOn(billId, paymentId, { ...ask, ...byAdmin("1234") });
    expect(refunded.status).toBe(200);
    expect(await refundRows(paymentId)).toMatchObject([{ authorizedBy: venue.adminId }]);
  });

  it("an override sent by an operator who may refund cash is never checked, so its right PIN does not clear the count", async () => {
    const { refundOn } = throttledApp();
    const billId = await bill120();
    const paymentId = paymentIdOf(await contributeOnEarlierDay(billId, "50.00"));
    const admin = await adminCookie();

    for (let i = 0; i < 4; i += 1) {
      expect((await refundOn(billId, paymentId, { ...ask, ...byAdmin("9999") })).status).toBe(401);
    }
    const unchecked = await refundOn(billId, paymentId, { ...ask, ...byAdmin("1234") }, admin);
    expect(unchecked.status).toBe(200);

    const still = await refundOn(billId, paymentId, { ...ask, ...byAdmin("1234") });
    expect(still.status).toBe(429);
    expect(still.json).toMatchObject({ code: "pin.throttled" });
  });
});

describe("refund retries (design §8 test 15, §5.1)", () => {
  it("answers the same refund sent twice with one refund row and one drawer job", async () => {
    const billId = await bill120();
    const paymentId = paymentIdOf(await contribute(billId, "50.00"));
    const body = { submissionId: randomUUID(), appliedAmount: "20.00", tipAmount: "0.00" };
    const jobsBefore = drawerJobCount();

    const first = await refund(billId, paymentId, body);
    const second = await refund(billId, paymentId, body);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect((second.json.refund as { id: string }).id).toBe(
      (first.json.refund as { id: string }).id,
    );
    expect(second.json).toMatchObject({ balance: { received: "30.00" } });
    const rows = await refundRows(paymentId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.drawerOpenedAt).toBe(rows[0]?.completedAt);
    expect(await refundDrawerOpens(paymentId)).toHaveLength(1);
    expect(drawerJobCount() - jobsBefore).toBe(1);
  });

  it("refuses the refund id resent with another amount, writing nothing", async () => {
    const billId = await bill120();
    const paymentId = paymentIdOf(await contribute(billId, "50.00"));
    const submissionId = randomUUID();
    expect(
      (await refund(billId, paymentId, { submissionId, appliedAmount: "20.00", tipAmount: "0.00" }))
        .status,
    ).toBe(200);

    const refused = await refund(billId, paymentId, {
      submissionId,
      appliedAmount: "15.00",
      tipAmount: "0.00",
    });

    expect(refused.status).toBe(409);
    expect(refused.json).toMatchObject({ code: "submission.id_reused", params: { submissionId } });
    expect(await refundRows(paymentId)).toHaveLength(1);
  });

  it("refuses a refund reusing the id of a payment, or of a refund of another payment, on the bill", async () => {
    const billId = await bill120();
    const paymentSubmission = randomUUID();
    const first = paymentIdOf(await contribute(billId, "30.00", paymentSubmission));
    const second = paymentIdOf(await contribute(billId, "20.00"));
    const refundSubmission = randomUUID();
    expect(
      (
        await refund(billId, first, {
          submissionId: refundSubmission,
          appliedAmount: "5.00",
          tipAmount: "0.00",
        })
      ).status,
    ).toBe(200);

    const reusedPayment = await refund(billId, second, {
      submissionId: paymentSubmission,
      appliedAmount: "5.00",
      tipAmount: "0.00",
    });
    const reusedRefund = await refund(billId, second, {
      submissionId: refundSubmission,
      appliedAmount: "5.00",
      tipAmount: "0.00",
    });

    expect(reusedPayment.status).toBe(409);
    expect(reusedPayment.json).toMatchObject({
      code: "submission.id_reused",
      params: { submissionId: paymentSubmission },
    });
    expect(reusedRefund.status).toBe(409);
    expect(reusedRefund.json).toMatchObject({
      code: "submission.id_reused",
      params: { submissionId: refundSubmission },
    });
    expect(await refundRows(second)).toEqual([]);
  });
});

function documentJobs() {
  return inTx((tx) =>
    tx
      .select({ id: printJobs.id, payload: printJobs.payload })
      .from(printJobs)
      .where(and(eq(printJobs.printerId, venue.printerId), eq(printJobs.kind, "document"))),
  );
}

describe("giving back the excess from a reduction", () => {
  async function sixtyHoldingFifty(): Promise<{ billId: string; paymentId: string }> {
    const billId = await tabWith("Wine bottle", "Octopus", "Croquettes");
    const paymentId = paymentIdOf(await contribute(billId, "50.00"));
    return { billId, paymentId };
  }

  it("giving back the excess after splitting off €30.00 issues the original bill once", async () => {
    const { billId, paymentId } = await sixtyHoldingFifty();

    const moved = await splitOff(billId, [2, 3]);
    expect(moved.status).toBe(200);
    expect(await lineTotals(moved.json.billId as string)).toEqual(["20.00", "10.00"]);
    expect(await lineTotals(billId)).toEqual(["30.00"]);
    expect(await statusOf(billId)).toBe("open");
    expect(fiscalRecordCount(billId)).toBe(0);

    expect(
      (await refund(billId, paymentId, { appliedAmount: "20.00", tipAmount: "0.00" })).status,
    ).toBe(200);
    expect(await statusOf(billId)).toBe("settled");
    expect(fiscalRecordCount(billId)).toBe(1);
    const [sale] = await saleOf(billId);
    expect(sale!.total).toBe(3000);
    expect(await tendersOf(sale!.id)).toMatchObject([
      { method: "cash", amount: 3000, tip: 0, billPaymentId: paymentId },
    ]);
  });

  it("giving back €10.00 after a €20.00 void issues the €40.00 invoice with no tip", async () => {
    const { billId, paymentId } = await sixtyHoldingFifty();

    const voided = await cancelItemHttp(suite.db, venue.app, venue.cookie, billId, 2);
    expect(voided.status).toBe(200);
    expect(await lineTotals(billId)).toEqual(["30.00", "10.00"]);
    expect(fiscalRecordCount(billId)).toBe(0);

    expect(
      (await refund(billId, paymentId, { appliedAmount: "10.00", tipAmount: "0.00" })).status,
    ).toBe(200);
    const jobsBefore = new Set((await documentJobs()).map((job) => job.id));
    expect(await statusOf(billId)).toBe("settled");
    expect(fiscalRecordCount(billId)).toBe(1);
    const [sale] = await saleOf(billId);
    expect(sale!.total).toBe(4000);
    expect(await tendersOf(sale!.id)).toEqual([
      { method: "cash", amount: 4000, tip: 0, billPaymentId: paymentId },
    ]);
    await printSaleReceipt(
      { db: suite.db, backend },
      { ...venue.cfg, origin: deviceOrigin(venue.deviceId) },
      billId,
      "original",
    );
    const tickets = (await documentJobs())
      .filter((job) => !jobsBefore.has(job.id))
      .map((job) => printedLines(job.payload).map((line) => line.trim().replace(/\s+/g, " ")))
      .filter((printed) => printed.some((line) => line.startsWith("TOTAL")));
    expect(tickets).toHaveLength(1);
    const printed = tickets[0]!;
    const start = printed.findIndex((line) => line.startsWith("TOTAL"));
    expect(printed[start]).toBe("TOTAL 40,00 €");
    expect(withoutRules(printed.slice(start + 1))).toEqual([
      "Tipo Base IVA Total",
      "10 % 36,36 3,64 40,00",
      "Efectivo 50,00 €",
      "Devolución -10,00 €",
    ]);
  });
});

describe("the ticket after a refund", () => {
  it("lists only the money actually given back, not a refund that did not complete", async () => {
    const billId = await tabWith("Wine bottle", "Octopus", "Croquettes");
    const paymentId = paymentIdOf(await contribute(billId, "50.00"));
    expect(
      (await refund(billId, paymentId, { appliedAmount: "10.00", tipAmount: "0.00" })).status,
    ).toBe(200);
    await inTx((tx) =>
      tx.insert(refundTable).values({
        billPaymentId: paymentId,
        ...billRefundFields(tx, venue.cfg.nodeId, paymentId),
        submissionId: randomUUID(),
        fingerprint: "f",
        appliedAmount: 700,
        reason: "error",
        authorizedBy: venue.adminId,
        requestedBy: venue.adminId,
        source: "device",
        deviceId: venue.deviceId,
        state: "failed",
        failedAt: new Date().toISOString(),
      }),
    );
    const jobsBefore = new Set((await documentJobs()).map((job) => job.id));

    await closedByButton(
      billId,
      await cancelItemHttp(suite.db, venue.app, venue.cookie, billId, 2),
    );

    await printSaleReceipt(
      { db: suite.db, backend },
      { ...venue.cfg, origin: deviceOrigin(venue.deviceId) },
      billId,
      "original",
    );
    const printed = (await documentJobs())
      .filter((job) => !jobsBefore.has(job.id))
      .flatMap((job) => printedLines(job.payload))
      .map((line) => line.trim().replace(/\s+/g, " "));
    expect(printed.filter((line) => line.startsWith("Devolución"))).toEqual([
      "Devolución -10,00 €",
    ]);
  });
});

describe("checking a card payment again", () => {
  const checkMissing = (id: string, key: string) =>
    request("POST", `/api/working-orders/${id}/payments/${key}/check`, { closeIfMissing: true });

  const reader = {
    method: "card",
    entry: "reader",
    applied: "18.00",
    tip: "0.00",
    simulationOutcome: "captured",
  } as const;

  it.each(["payments", "item-payments"])("Check beats delayed Charge on %s", async (route) => {
    const id = await tabWith("Cake", "Paella");
    const submissionId = randomUUID();
    const [lineId] = await lineIdsOf(id, [1]);
    const ask =
      route === "payments"
        ? { kind: "contribution", amount: "18.00" }
        : {
            picks: [{ lineId }],
            expectedPartyRevision: await partyRevisionOf(id),
            expectedEdits: [await inTx((tx) => readBillEditState(tx, id))],
          };
    const charge = (key: string) =>
      request("POST", `/api/working-orders/${id}/${route}`, {
        ...reader,
        ...ask,
        submissionId: key,
      });
    let pause!: () => void;
    let resume!: () => void;
    const paused = new Promise<void>((resolve) => (pause = resolve));
    const release = new Promise<void>((resolve) => (resume = resolve));
    const delay = async () => {
      pause();
      await release;
    };
    const collect = vi.spyOn(SimulatorPaymentProvider.prototype, "collect");
    const take = billReader.takeReaderBillPayment;
    const items = itemsReader.payForItems;
    const start =
      route === "payments"
        ? vi.spyOn(billReader, "takeReaderBillPayment").mockImplementationOnce(async (...args) => {
            await delay();
            return take(...args);
          })
        : vi.spyOn(itemsReader, "payForItems").mockImplementationOnce(async (...args) => {
            await delay();
            return items(...args);
          });
    try {
      const delayed = charge(submissionId);
      expect(await Promise.race([paused, delayed])).toBeUndefined();
      const checked = await checkMissing(id, submissionId);
      resume();
      const late = await delayed;
      expect.soft(checked.json).toEqual({ outcome: "not_received" });
      expect.soft(late.json).toMatchObject({ code: "submission.id_reused" });
      expect.soft(collect).not.toHaveBeenCalled();
      expect(await paymentRows(id)).toEqual([]);
      expect(await lineIdsOf(id, [1])).toEqual([lineId]);
      expect((await checkMissing(id, submissionId)).json).toEqual({ outcome: "not_received" });
      expect((await charge(randomUUID())).status).toBe(200);
    } finally {
      resume();
      start.mockRestore();
      collect.mockRestore();
    }
  });

  it("Charge wins on another bill even with the same key and holds the amount during Check", async () => {
    const id = await bill120();
    const submissionId = randomUUID();
    expect((await checkMissing(await bill120(), submissionId)).json).toEqual({
      outcome: "not_received",
    });
    const original = SimulatorPaymentProvider.prototype.collect;
    const collect = vi
      .spyOn(SimulatorPaymentProvider.prototype, "collect")
      .mockImplementationOnce(async function (this: SimulatorPaymentProvider, params) {
        expect((await checkMissing(id, submissionId)).json).toEqual({ outcome: "unknown" });
        expect((await balance(id)).json).toMatchObject({ reserved: "18.00" });
        return original.call(this, params);
      });
    try {
      const paid = await request("POST", `/api/working-orders/${id}/payments`, {
        ...reader,
        submissionId,
        kind: "contribution",
        amount: "18.00",
      });
      expect(paid.json).toMatchObject({ outcome: "received" });
      expect((await checkMissing(id, submissionId)).json).toMatchObject({ outcome: "received" });
      expect(collect).toHaveBeenCalledTimes(1);
      expect(await paymentRows(id)).toHaveLength(1);
    } finally {
      collect.mockRestore();
    }
  });

  it("stays unknown for an absent bill or a marked bill ended on the old box", async () => {
    expect((await checkMissing(randomUUID(), randomUUID())).json).toEqual({ outcome: "unknown" });
    const id = await bill120();
    await inTx((tx) =>
      tx
        .update(workingOrders)
        .set({ beforeRestore: true, status: "abandoned" })
        .where(eq(workingOrders.id, id)),
    );
    expect((await checkMissing(id, randomUUID())).json).toEqual({ outcome: "unknown" });
  });

  it("keeps a copied bill unknown until staff confirm service continues", async () => {
    const id = await tabWith("Cake");
    await inTx((tx) => fireAll(tx, venue.cfg, id));
    await inTx((tx) => serveLine(tx, venue.cfg, id, 1));
    const key = randomUUID();
    const mark = (beforeRestore: boolean, bill = id) =>
      inTx((tx) =>
        tx.update(workingOrders).set({ beforeRestore }).where(eq(workingOrders.id, bill)),
      );
    await mark(true);
    expect((await checkMissing(id, key)).json).toEqual({ outcome: "unknown" });
    await mark(false);
    expect((await checkMissing(id, key)).json).toEqual({ outcome: "not_received" });
    await printOrderForTest(
      { db: suite.db, backend, clock, admission: testTradingAdmission() },
      { ...venue.cfg, origin: deviceOrigin(venue.deviceId) },
      id,
      venue.staffId,
    );
    const reopened = await request("POST", `/api/working-orders/${id}/split-after-print`, {});
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    await mark(true, reopened.json.billId as string);
    expect((await checkMissing(id, randomUUID())).json).toEqual({ outcome: "unknown" });
  });

  it("checks after a profile change removes card access", async () => {
    const id = await bill120();
    const move = (deviceProfileId: string) =>
      suite.db.update(devices).set({ deviceProfileId }).where(eq(devices.id, venue.deviceId));
    await move(venue.handheldProfileId);
    try {
      expect((await checkMissing(id, randomUUID())).json).toEqual({ outcome: "not_received" });
    } finally {
      await move(venue.profileId);
    }
  });

  it("checks after signing back in without payment permission, never signed out", async () => {
    const url = `/api/working-orders/${await bill120()}/payments/${randomUUID()}/check`;
    const device = venue.cookie.split("; ").find((part) => part.startsWith(`${DEVICE_COOKIE}=`));
    const body = { closeIfMissing: true };
    expect((await request("POST", url, body, device)).status).toBe(401);
    const { token } = await signInWithoutPermissions();
    const checked = await request("POST", url, body, `${SESSION_COOKIE}=${token}; ${device}`);
    expect(checked.json).toEqual({ outcome: "not_received" });
  });

  it.each(["replace", "count-paid"])("requires payment.take for %s", async (choice) => {
    const billId = await bill120();
    const session = await signInWithoutPermissions();
    const device = venue.cookie.split("; ").find((part) => part.startsWith(`${DEVICE_COOKIE}=`));
    const refused = await request(
      "POST",
      `/api/working-orders/${billId}/payments/${randomUUID()}/${choice}`,
      undefined,
      `${SESSION_COOKIE}=${session.token}; ${device}`,
    );
    expect(refused.status).toBe(403);
    expect(refused.json).toMatchObject({
      code: "authorization.not_permitted",
      params: { permission: "payment.take" },
    });
  });

  it("keeps a pending card reserved when its provider row is missing", async () => {
    const billId = await bill120();
    const submissionId = randomUUID();
    await insertBillPayment(billId, {
      submissionId,
      method: "card",
      tendered: null,
      state: "pending",
      receivedAt: null,
    });
    const result = await request(
      "POST",
      `/api/working-orders/${billId}/payments/${submissionId}/check`,
    );
    expect(result).toEqual({ status: 200, json: { outcome: "unknown" } });
    expect(await paymentRows(billId)).toMatchObject([{ submissionId, state: "pending" }]);
    expect((await balance(billId)).json).toMatchObject({
      reserved: "10.00",
      outstanding: "110.00",
    });
  });

  it("does not report cash as a reader charge", async () => {
    const billId = await bill120();
    const submissionId = randomUUID();
    expect((await contribute(billId, "10.00", submissionId)).status).toBe(200);
    const checked = await request(
      "POST",
      `/api/working-orders/${billId}/payments/${submissionId}/check`,
    );
    expect(checked.json).toEqual({ outcome: "unknown" });
  });

  it("keeps a missing submission unknown without starting a payment", async () => {
    const billId = await bill120();
    const result = await request(
      "POST",
      `/api/working-orders/${billId}/payments/${randomUUID()}/check`,
    );
    expect(result).toEqual({ status: 200, json: { outcome: "unknown" } });
    expect(await paymentRows(billId)).toEqual([]);
  });
});

describe("a payment no card provider stands behind", () => {
  it("refuses a refund of a card payment with no provider row as unsupported, changing nothing", async () => {
    const billId = await bill120();
    const [row] = await inTx((tx) =>
      tx
        .insert(billPayments)
        .values({
          workingOrderId: billId,
          submissionId: randomUUID(),
          fingerprint: "attested",
          kind: "contribution",
          method: "card",
          applied: 2000,
          state: "received",
          receivedAt: new Date().toISOString(),
          requestedBy: venue.staffId,
          source: "device",
          deviceId: venue.deviceId,
        })
        .returning({ id: billPayments.id }),
    );

    const refused = await refund(billId, row!.id, { appliedAmount: "5.00", tipAmount: "0.00" });

    expect(refused.status).toBe(422);
    expect(refused.json).toEqual({
      code: "bill.refund_unsupported",
      params: { paymentId: row!.id },
    });
    expect(
      await inTx((tx) =>
        tx.select().from(refundTable).where(eq(refundTable.billPaymentId, row!.id)),
      ),
    ).toEqual([]);
    expect((await balance(billId)).json).toMatchObject({ received: "20.00" });
  });
});

describe("a reader payment on a device that changes profile while it is starting", () => {
  async function readerOnStripe(log: Logger = quiet) {
    const [profile] = await inTx((tx) =>
      tx
        .select({ id: deviceProfiles.id })
        .from(deviceProfiles)
        .where(eq(deviceProfiles.name, "Counter till")),
    );
    const device = await enrolDeviceForTest(suite.db, venue.cfg, {
      name: `Bar ${randomUUID()}`,
      profileId: profile!.id,
    });
    const session = await inTx((tx) =>
      loginWithPin(tx, { deviceId: device.deviceId, personId: venue.staffId, pin: "5555" }),
    );
    const [movedTo] = await inTx((tx) =>
      seedDeviceProfiles(tx, {
        name: `Moved to ${randomUUID()}`,
        formFactor: "pos",
        capabilities: [...BASIC_ACTIONS, "integrated-card-payment"],
      }),
    );
    const [reader] = await inTx((tx) =>
      tx
        .insert(cardReaders)
        .values({ provider: "stripe", providerRef: `reader_${randomUUID()}`, name: "Bar" })
        .returning({ id: cardReaders.id }),
    );
    await suite.db
      .update(cardReaders)
      .set({ heldByDeviceId: device.deviceId })
      .where(eq(cardReaders.id, reader!.id));
    const client = new FakeStripe();
    const moveTo = (profileId: string) =>
      suite.db
        .update(devices)
        .set({ deviceProfileId: profileId })
        .where(eq(devices.id, device.deviceId));
    let moveOnNextCollect = false;
    // Moves the device, when asked, once the route has made its checks and before `collect` writes
    // its row.
    class MovingProvider extends StripeTerminalProvider {
      override async collect(params: CollectParams): Promise<PaymentResult> {
        if (moveOnNextCollect) {
          moveOnNextCollect = false;
          await moveTo(movedTo!.id);
        }
        return super.collect(params);
      }
    }
    const provider = new MovingProvider({
      captureAlerts,
      client,
      db: suite.db,
      poll: { maxAttempts: 3, intervalMs: 0, sleep: () => Promise.resolve() },
    });
    const app = new Hono();
    mountRequestId(app, () => {}, Date.now);
    mountTillApi(
      app,
      {
        admission: testTradingAdmission(),
        db: suite.db,
        backend,
        clock,
        cfg: venue.cfg,
        secureCookies: false,
        venueLocale: LOCALE,
        pool: { get: () => Promise.resolve(provider), evict: () => {} },
      },
      log,
    );
    const billId = await bill120();
    const cookie = `${SESSION_COOKIE}=${session.token}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
    const pay = async (amount: string, submissionId = randomUUID()) =>
      app.request(`/api/working-orders/${billId}/payments`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-request-id": "reader-payment",
          cookie,
        },
        body: JSON.stringify({
          submissionId,
          expectedEdit: await inTx((tx) => readBillEditState(tx, billId)),
          kind: "contribution",
          amount,
          method: "card",
          entry: "reader",
          readerId: reader!.id,
          applied: amount,
          tip: "0.00",
        }),
      });
    return {
      billId,
      client,
      pay,
      provider,
      anotherSession: async () => {
        const other = await inTx((tx) =>
          loginWithPin(tx, { deviceId: device.deviceId, personId: venue.staffId, pin: "5555" }),
        );
        return `${SESSION_COOKIE}=${other.token}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
      },
      choose: (submissionId: string, choice: "replace" | "count-paid", as = cookie) =>
        app.request(`/api/working-orders/${billId}/payments/${submissionId}/${choice}`, {
          method: "POST",
          headers: { cookie: as },
        }),
      check: (submissionId: string, id = billId) =>
        app.request(`/api/working-orders/${id}/payments/${submissionId}/check`, {
          method: "POST",
          headers: { cookie },
        }),
      loseReader: () =>
        suite.db
          .update(cardReaders)
          .set({ heldByDeviceId: null })
          .where(eq(cardReaders.id, reader!.id)),
      cancel: (submissionId: string, as = cookie) =>
        app.request(
          `/api/working-orders/${billId}/payments/${encodeURIComponent(submissionId)}/cancel`,
          {
            method: "POST",
            headers: { cookie: as },
          },
        ),
      moveOnNextCollect: () => {
        moveOnNextCollect = true;
      },
      moveBack: () => moveTo(profile!.id),
    };
  }

  const billPaymentStates = (billId: string) =>
    inTx((tx) =>
      tx
        .select({ state: billPayments.state })
        .from(billPayments)
        .where(eq(billPayments.workingOrderId, billId)),
    );

  it("refuses device.profile_changed and writes no card payment", async () => {
    const { billId, client, pay, moveOnNextCollect } = await readerOnStripe();
    moveOnNextCollect();

    const res = await pay("30.00");

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "device.profile_changed" } });
    expect(client.lastCreateIntent).toBeUndefined();
    expect(
      await inTx((tx) => tx.select().from(payments).where(eq(payments.workingOrderId, billId))),
    ).toEqual([]);
  });

  it("fails the refused bill payment at once, so nothing stays reserved and the whole bill can be paid", async () => {
    const { billId, pay, moveOnNextCollect, moveBack } = await readerOnStripe();
    moveOnNextCollect();

    expect((await pay("30.00")).status).toBe(409);

    expect(await billPaymentStates(billId)).toEqual([{ state: "failed" }]);
    expect((await balance(billId)).json).toMatchObject({
      reserved: "0.00",
      outstanding: "120.00",
    });
    await moveBack();
    const retry = await pay("120.00");
    expect(retry.status).toBe(200);
    expect(await retry.json()).toMatchObject({ outcome: "received" });
  });

  it.each(["failed", "captured"] as const)(
    "binds reader stop to the original payment and keeps the final %s outcome",
    async (final) => {
      const { billId, client, provider, pay, cancel, anotherSession } = await readerOnStripe();
      if (final === "failed") {
        vi.spyOn(client, "readerOutcome").mockResolvedValueOnce({ status: "failed" });
      }
      const stop = vi.fn(() => Promise.resolve("requested" as const));
      let offered!: () => void;
      let settle!: () => void;
      const ready = new Promise<void>((resolve) => {
        offered = resolve;
      });
      const settled = new Promise<void>((resolve) => {
        settle = resolve;
      });
      const collect = provider.collect.bind(provider);
      vi.spyOn(provider, "collect").mockImplementationOnce(async (params) => {
        params.onReaderCheckout?.(stop);
        offered();
        await settled;
        return collect(params);
      });
      const submissionId = randomUUID();
      const original = pay("30.00", submissionId);
      try {
        await ready;
        for (const cookie of [venue.cookie, await anotherSession()]) {
          const wrongSession = await cancel(submissionId, cookie);
          expect(wrongSession.status).toBe(200);
          expect(await wrongSession.json()).toEqual({ outcome: "unavailable" });
        }
        const wrongSubmission = await cancel(randomUUID());
        expect(await wrongSubmission.json()).toEqual({ outcome: "unavailable" });
        expect(stop).not.toHaveBeenCalled();

        const response = await cancel(submissionId);
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ outcome: "requested" });
        expect(stop).toHaveBeenCalledTimes(1);
      } finally {
        settle();
        await original;
      }

      const answer = await (await original).json();
      if (final === "failed") {
        expect(answer).toMatchObject({ outcome: "declined", balance: { reserved: "0.00" } });
        expect(await (await pay("30.00")).json()).toMatchObject({ outcome: "received" });
      } else {
        expect(answer).toMatchObject({ outcome: "received", balance: { received: "30.00" } });
        expect(await (await pay("30.00", submissionId)).json()).toMatchObject(
          withoutRefundNeeds(answer),
        );
        expect(await billPaymentStates(billId)).toEqual([{ state: "received" }]);
      }
      expect(await (await cancel(submissionId)).json()).toEqual({ outcome: "unavailable" });
    },
  );

  it("returns the reader's reason when a card is declined", async () => {
    const log = vi.fn<Logger>();
    const { billId, client, pay } = await readerOnStripe(log);
    vi.spyOn(client, "readerOutcome").mockResolvedValue({
      status: "failed",
      failureCode: "lost_card",
    });
    const res = await pay("30.00");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ outcome: "declined", failureReason: "lost_card" });
    expect(log).toHaveBeenCalledWith("warn", "payment.collection_failed", {
      orderId: billId,
      outcome: "declined",
      requestId: "reader-payment",
    });
  });

  it.each(["before", "during"])(
    "handles Count as paid %s Stop on a live Stripe checkout",
    async (when) => {
      const { client, pay, choose, billId, anotherSession } = await readerOnStripe();
      client.stallNext();
      const submission = randomUUID();
      let entered!: () => void;
      let resume!: () => void;
      const ready = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const waiting = new Promise<void>((resolve) => {
        resume = resolve;
      });
      vi.spyOn(client, "readerOutcome").mockImplementationOnce(async () => {
        entered();
        await waiting;
        return { status: "in_progress" as const };
      });
      const other = await anotherSession();
      let competing: unknown;
      const stop = client.cancelReaderAction.bind(client);
      const cancel = vi
        .spyOn(client, "cancelReaderAction")
        .mockImplementationOnce(async (reader) => {
          competing = await (await choose(submission, "count-paid", other)).json();
          await stop(reader);
        });
      const original = pay("30.00", submission);
      try {
        await ready;
        const reading = clock.now();
        const later = vi
          .spyOn(clock, "now")
          .mockReturnValue({ ...reading, instant: new Date(reading.instant.getTime() + 61000) });
        try {
          if (when === "before") {
            const stale = await billSubmissions.findSubmission(suite.db, billId, submission);
            expect(await (await choose(submission, "count-paid", other)).json()).toMatchObject({
              outcome: "count-paid",
            });
            const firstRead = vi
              .spyOn(billSubmissions, "findSubmission")
              .mockResolvedValueOnce(stale);
            try {
              expect(await (await choose(submission, "replace")).json()).toMatchObject({
                outcome: "unavailable",
              });
              expect(cancel).not.toHaveBeenCalled();
            } finally {
              firstRead.mockRestore();
            }
            return;
          }
          const answer = await (await choose(submission, "replace")).json();
          expect(competing).toMatchObject({ outcome: "unavailable" });
          expect(answer).toMatchObject({
            outcome: "replace",
            stop: "requested",
          });
          expect(cancel).toHaveBeenCalledTimes(1);
          expect((await balance(billId)).json).toMatchObject({
            reserved: "0.00",
            payments: [{ readerChoice: "replace" }],
          });
          const [row] = await suite.db
            .select()
            .from(billPayments)
            .where(eq(billPayments.workingOrderId, billId));
          expect(row!.readerCheckedAt).toBeNull();
        } finally {
          later.mockRestore();
        }
      } finally {
        resume();
        await original;
      }
    },
  );

  it("checks only the named bill after losing the reader and records the charge once", async () => {
    const { billId, client, pay, check, loseReader } = await readerOnStripe();
    const submission = randomUUID();
    client.throwOnPollNext();
    await pay("30.00", submission);
    expect(await billPaymentStates(billId)).toEqual([{ state: "pending" }]);
    await loseReader();
    const other = await check(submission, await bill120());
    expect(other.status).toBe(200);
    expect(await other.json()).toEqual({ outcome: "unknown" });
    expect(await billPaymentStates(billId)).toEqual([{ state: "pending" }]);
    client.unreachableNext();
    expect(await (await check(submission)).json()).toMatchObject({ outcome: "unknown" });
    expect((await balance(billId)).json).toMatchObject({
      payments: [{ state: "pending", readerCheckedAt: expect.any(String) }],
    });
    for (let i = 0; i < 2; i++) {
      expect(await (await check(submission)).json()).toMatchObject({ outcome: "received", billId });
    }
    expect(await billPaymentStates(billId)).toEqual([{ state: "received" }]);
    expect(client.processedReaders).toHaveLength(1);
  });

  it("charges the card and receives the bill payment when the device stays on its profile", async () => {
    const { billId, client, pay } = await readerOnStripe();

    const res = await pay("30.00");

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      outcome: "received",
      balance: { received: "30.00", reserved: "0.00" },
    });
    expect(client.lastCreateIntent).toBeDefined();
    expect(await billPaymentStates(billId)).toEqual([{ state: "received" }]);
    expect(
      await inTx((tx) =>
        tx
          .select({ state: payments.state })
          .from(payments)
          .where(eq(payments.workingOrderId, billId)),
      ),
    ).toEqual([{ state: "captured" }]);
  });
});

describe("abandoning a bill after a full refund (design §8 test 14, §4.5)", () => {
  it("refuses abandoning a bill holding a contribution, and abandons it once that is refunded", async () => {
    const billId = await tabWith("Cake");
    const paymentId = paymentIdOf(await contribute(billId, "5.00"));

    const refused = await request("DELETE", `/api/working-orders/${billId}`);
    expect(refused.status).toBe(409);
    expect(refused.json).toMatchObject({
      code: "bill.payments_received",
      params: { workingOrderId: billId },
    });
    expect(await statusOf(billId)).toBe("open");

    expect(
      (await refund(billId, paymentId, { appliedAmount: "5.00", tipAmount: "0.00" })).status,
    ).toBe(200);
    const abandoned = await request("DELETE", `/api/working-orders/${billId}`);

    expect(abandoned.status).toBe(200);
    expect(await statusOf(billId)).toBe("abandoned");
  });
});

// Owner decision 2026-10-01 (B30): card slips are kept in the cash drawer, so a hand-keyed card opens
// the drawer of the till that took it, when that till's drawer printer has one attached.
describe("a hand-keyed card bill payment and the cash drawer", () => {
  const manualCard = {
    kind: "contribution",
    amount: "40.00",
    method: "card",
    entry: "manual",
    applied: "40.00",
    tip: "0.00",
  } as const;

  async function opensFor(paymentId: string) {
    return inTx((tx) =>
      tx.select().from(drawerOpens).where(eq(drawerOpens.billPaymentId, paymentId)),
    );
  }

  it("opens the drawer once for a payment that settles the bill, naming the payment and not the invoice, and once only on a resend", async () => {
    const billId = await tabWith("Steak");
    const submissionId = randomUUID();
    const body = { ...manualCard, amount: "25.00", applied: "25.00", submissionId };
    const before = drawerJobCount();

    const first = await request("POST", `/api/working-orders/${billId}/payments`, body);
    const again = await request("POST", `/api/working-orders/${billId}/payments`, body);

    expect(first.status).toBe(200);
    expect(first.json.invoice).toMatchObject({ total: "25.00" });
    expect(again.status).toBe(200);
    const paymentId = paymentIdOf(first);
    expect(await opensFor(paymentId)).toMatchObject([
      {
        reason: "card_slip",
        billPaymentId: paymentId,
        saleId: null,
        deviceId: venue.deviceId,
        printerId: venue.printerId,
        personId: venue.staffId,
      },
    ]);
    expect(drawerJobCount() - before).toBe(1);
  });

  it("opens no drawer for a hand-keyed card taken on a handheld whose profile does not allow the drawer", async () => {
    const billId = await bill120();
    const before = drawerJobCount();

    const paid = await request(
      "POST",
      `/api/working-orders/${billId}/payments`,
      { ...manualCard, submissionId: randomUUID() },
      venue.handheldCookie,
    );

    expect(paid.status).toBe(200);
    expect(await opensFor(paymentIdOf(paid))).toEqual([]);
    expect(drawerJobCount()).toBe(before);
  });

  it("opens no drawer for a card taken on the connected card machine", async () => {
    const billId = await bill120();
    const before = drawerJobCount();

    const paid = await request("POST", `/api/working-orders/${billId}/payments`, {
      ...manualCard,
      entry: "reader",
      submissionId: randomUUID(),
      simulationOutcome: "captured",
    });

    expect(paid.json).toMatchObject({ outcome: "received" });
    expect(await opensFor(paymentIdOf(paid))).toEqual([]);
    expect(drawerJobCount()).toBe(before);
  });

  it("opens no drawer for a hand-keyed card at another till whose drawer printer has none", async () => {
    const otherTill = await withTransaction(suite.db, async (tx) => {
      const [profile] = await seedDeviceProfiles(tx, {
        name: "Second till",
        formFactor: "pos",
        capabilities: [...BASIC_ACTIONS, "open-cash-drawer"],
      });
      const printer = await createPrinter(tx, {
        name: "Terrace receipts",
        transport: "cloud_poll",
        pollId: `poll-${randomUUID()}`,
        hasCashDrawer: false,
      });
      return { profileId: profile!.id, printerId: printer.id };
    });
    const device = await enrolDeviceForTest(suite.db, venue.cfg, {
      name: "Terrace till",
      profileId: otherTill.profileId,
    });
    suite.db.run(
      sql`update devices set receipt_printer_id = ${otherTill.printerId}, cash_drawer_printer_id = ${otherTill.printerId} where id = ${device.deviceId}`,
    );
    const session = await inTx((tx) =>
      loginWithPin(tx, { deviceId: device.deviceId, personId: venue.staffId, pin: "5555" }),
    );
    const cookie = `${SESSION_COOKIE}=${session.token}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
    const billId = await bill120();
    const before = drawerJobCount();

    const paid = await request(
      "POST",
      `/api/working-orders/${billId}/payments`,
      { ...manualCard, submissionId: randomUUID() },
      cookie,
    );

    expect(paid.status).toBe(200);
    expect(await opensFor(paymentIdOf(paid))).toEqual([]);
    expect(drawerJobCount()).toBe(before);
  });
});

describe("a till whose profile does not allow the drawer it prints to", () => {
  const setTillCapabilities = (capabilities: string[]) =>
    suite.db.run(
      sql`update device_profiles set capabilities = ${JSON.stringify(capabilities)}
        where id = (select device_profile_id from devices where id = ${venue.deviceId})`,
    );
  beforeEach(() => {
    setTillCapabilities([...BASIC_ACTIONS, "integrated-card-payment", "take-cash"]);
  });
  afterEach(() => {
    setTillCapabilities([
      ...BASIC_ACTIONS,
      "integrated-card-payment",
      "open-cash-drawer",
      "take-cash",
    ]);
  });

  async function opensFor(paymentId: string) {
    return inTx((tx) =>
      tx.select().from(drawerOpens).where(eq(drawerOpens.billPaymentId, paymentId)),
    );
  }

  it("takes cash against a bill without opening the drawer", async () => {
    const billId = await bill120();
    const before = drawerJobCount();

    const paid = await contribute(billId, "10.00");

    expect(paid.status).toBe(200);
    expect(await opensFor(paymentIdOf(paid))).toEqual([]);
    expect(drawerJobCount()).toBe(before);
  });

  it("takes a hand-keyed card against a bill without opening the drawer for its slip", async () => {
    const billId = await bill120();
    const before = drawerJobCount();

    const paid = await request("POST", `/api/working-orders/${billId}/payments`, {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "40.00",
      method: "card",
      entry: "manual",
      applied: "40.00",
      tip: "0.00",
    });

    expect(paid.status).toBe(200);
    expect(await opensFor(paymentIdOf(paid))).toEqual([]);
    expect(drawerJobCount()).toBe(before);
  });

  it("gives cash back from a bill payment without opening the drawer", async () => {
    const billId = await bill120();
    const paymentId = paymentIdOf(await contribute(billId, "50.00"));
    const before = drawerJobCount();

    const refunded = await refund(billId, paymentId, {
      appliedAmount: "20.00",
      tipAmount: "0.00",
      reason: "Overcharged",
    });

    expect(refunded.status).toBe(200);
    expect(await refundRows(paymentId)).toMatchObject([{ state: "completed" }]);
    expect(await refundDrawerOpens(paymentId)).toEqual([]);
    expect(drawerJobCount()).toBe(before);
  });
});

describe("a refund's supervisor PIN is checked before the write lock is taken", () => {
  afterEach(async () => {
    await watchedOrder();
  });

  const anotherWriter = () => withTransaction(suite.db, (tx) => tx.execute(sql`select 1`));
  const byAdmin = (pin: string) => ({ override: { personId: venue.adminId, pin } });
  const ask = { appliedAmount: "1.00", tipAmount: "0.00" };

  /** The till routes with a wrong-PIN limit of their own, on a clock that does not move. */
  function refundsWithOwnLimit({ rawBody = false }: { rawBody?: boolean } = {}) {
    const app = new Hono();
    mountTillApi(
      app,
      {
        admission: testTradingAdmission(),
        db: suite.db,
        backend,
        clock,
        cfg: venue.cfg,
        secureCookies: false,
        venueLocale: LOCALE,
        cardProvider: new SimulatorPaymentProvider(suite.db),
        pinThrottle: createPinThrottle({ now: () => 1_000_000 }),
      },
      quiet,
    );
    return async (billId: string, paymentId: string, body: RefundBody, cookie = venue.cookie) => {
      const res = await app.request(`/api/working-orders/${billId}/payments/${paymentId}/refunds`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          submissionId: randomUUID(),
          reason: "Customer requested it",
          ...body,
        }),
      });
      const json = (await res.json()) as Record<string, unknown>;
      return {
        status: res.status,
        json: rawBody ? json : ((json.error as Record<string, unknown>) ?? json),
      };
    };
  }

  /** The admin, who holds `sale.refund`, signed in on the staff session's device. */
  async function adminCookie(): Promise<string> {
    const adminSession = await inTx((tx) =>
      loginWithPin(tx, { deviceId: venue.deviceId, personId: venue.adminId, pin: "1234" }),
    );
    const deviceCookie = venue.cookie
      .split("; ")
      .find((part) => part.startsWith(`${DEVICE_COOKIE}=`));
    return `${SESSION_COOKIE}=${adminSession.token}; ${deviceCookie}`;
  }

  /** A bill paid €40.00 by a card keyed into a terminal Waitron does not talk to. */
  async function handKeyedCard(): Promise<{ billId: string; paymentId: string }> {
    const billId = await bill120();
    const paymentId = paymentIdOf(
      await pay(billId, {
        kind: "contribution",
        amount: "40.00",
        method: "card",
        entry: "manual",
        applied: "40.00",
        tip: "0.00",
      }),
    );
    return { billId, paymentId };
  }

  function setAdmin(values: { status?: "active" | "suspended"; pin?: string }) {
    return withTransaction(suite.db, (tx) =>
      tx
        .update(persons)
        .set(
          withFoldedPersonChanges({
            ...(values.status === undefined ? {} : { status: values.status }),
            ...(values.pin === undefined ? {} : { pinHash: fixturePinHash(values.pin) }),
          }),
        )
        .where(eq(persons.id, venue.adminId)),
    );
  }

  it("gives unknown, suspended and wrong-PIN refund overrides one answer and one derivation", async () => {
    const pinHash = fixturePinHash("5555");
    const [suspended, active] = await inTx((tx) =>
      seedPersons(tx, [
        { displayName: "Suspended refund manager", role: "manager", status: "suspended", pinHash },
        { displayName: "Active refund manager", role: "manager", pinHash },
      ]),
    );
    const refundOn = refundsWithOwnLimit({ rawBody: true });
    const causes = {
      unknown: { personId: randomUUID(), pin: "5555" },
      suspended: { personId: suspended!.id, pin: "5555" },
      wrongPin: { personId: active!.id, pin: "0000" },
    };
    for (const [cause, override] of Object.entries(causes)) {
      const billId = await bill120();
      const paymentId = paymentIdOf(await contributeOnEarlierDay(billId, "50.00"));
      const before = drawerJobCount();
      const { result, outside, order } = await watchingDerivations(() =>
        refundOn(billId, paymentId, { ...ask, override }),
      );
      expect(result, cause).toEqual({
        status: 401,
        json: { error: { code: "pin.invalid", params: {} } },
      });
      expect(outside + order.length, cause).toBe(1);
      expect(await refundRows(paymentId), cause).toEqual([]);
      expect(await refundDrawerOpens(paymentId), cause).toEqual([]);
      expect(drawerJobCount(), cause).toBe(before);
    }
  });

  it("gives unknown, suspended and wrong-PIN manual-refund confirmers one answer and one derivation", async () => {
    const pinHash = fixturePinHash("5555");
    const [suspended, active] = await inTx((tx) =>
      seedPersons(tx, [
        { displayName: "Suspended confirmer", role: "manager", status: "suspended", pinHash },
        { displayName: "Active confirmer", role: "manager", pinHash },
      ]),
    );
    const refundOn = refundsWithOwnLimit({ rawBody: true });
    const causes = {
      unknown: { personId: randomUUID(), pin: "5555" },
      suspended: { personId: suspended!.id, pin: "5555" },
      wrongPin: { personId: active!.id, pin: "0000" },
    };
    for (const [cause, override] of Object.entries(causes)) {
      const { billId, paymentId } = await handKeyedCard();
      const before = drawerJobCount();
      const { result, outside, order } = await watchingDerivations(() =>
        refundOn(billId, paymentId, { ...ask, manualConfirmed: true, override }),
      );
      expect(result, cause).toEqual({
        status: 401,
        json: { error: { code: "pin.invalid", params: {} } },
      });
      expect(outside + order.length, cause).toBe(1);
      expect(await refundRows(paymentId), cause).toEqual([]);
      expect(await refundDrawerOpens(paymentId), cause).toEqual([]);
      expect(drawerJobCount(), cause).toBe(before);
    }
  });

  it("refunds on a supervisor's override while another writer commits during the PIN check", async () => {
    const refundOn = refundsWithOwnLimit();
    const billId = await bill120();
    const paymentId = paymentIdOf(await contributeOnEarlierDay(billId, "50.00"));
    watchDerivationsAndLock(suite.db, "1234", anotherWriter, anotherWriter, anotherWriter);

    const res = await refundOn(billId, paymentId, { ...ask, ...byAdmin("1234") });

    expect(res.status).toBe(200);
    expect(await watchedOrder()).toEqual(["writer", "derived"]);
    expect(await refundRows(paymentId)).toMatchObject([{ authorizedBy: venue.adminId }]);
  });

  it("confirms a hand-keyed card refund while another writer commits during the confirmer's PIN check", async () => {
    const refundOn = refundsWithOwnLimit();
    const { billId, paymentId } = await handKeyedCard();
    watchDerivationsAndLock(suite.db, "1234", anotherWriter, anotherWriter, anotherWriter);

    const res = await refundOn(billId, paymentId, {
      ...ask,
      manualConfirmed: true,
      ...byAdmin("1234"),
    });

    expect(res.status).toBe(200);
    expect(await watchedOrder()).toEqual(["writer", "derived"]);
    expect(await refundRows(paymentId)).toMatchObject([
      { state: "completed", authorizedBy: venue.adminId },
    ]);
  });

  it("refuses an override whose supervisor is suspended while the PIN's key is being derived, writing nothing", async () => {
    const refundOn = refundsWithOwnLimit();
    const billId = await bill120();
    const paymentId = paymentIdOf(await contributeOnEarlierDay(billId, "50.00"));
    watchDerivationsAndLock(suite.db, "1234", () => setAdmin({ status: "suspended" }));

    try {
      const res = await refundOn(billId, paymentId, { ...ask, ...byAdmin("1234") });

      // The row changed after the early check, so the transaction derives the key again.
      expect(await watchedOrder()).toEqual([
        "writer",
        "derived",
        "derived under the request's lock",
      ]);
      expect(res.status).toBe(401);
      expect(res.json).toEqual({ code: "pin.invalid", params: {} });
      expect(await refundRows(paymentId)).toEqual([]);
    } finally {
      await setAdmin({ status: "active" });
    }
  });

  it("refuses a hand-keyed card refund whose confirmer's PIN changes while its key is being derived, writing nothing", async () => {
    const refundOn = refundsWithOwnLimit();
    const { billId, paymentId } = await handKeyedCard();
    watchDerivationsAndLock(suite.db, "1234", () => setAdmin({ pin: "4321" }));

    try {
      const res = await refundOn(billId, paymentId, {
        ...ask,
        manualConfirmed: true,
        ...byAdmin("1234"),
      });

      // The row changed after the early check, so the transaction derives the key again.
      expect(await watchedOrder()).toEqual([
        "writer",
        "derived",
        "derived under the request's lock",
      ]);
      expect(res.status).toBe(401);
      expect(res.json).toEqual({ code: "pin.invalid", params: {} });
      expect(await refundRows(paymentId)).toEqual([]);
    } finally {
      await setAdmin({ pin: "1234" });
    }
  });

  it("derives no key for an override sent by an operator who may refund the payment", async () => {
    const refundOn = refundsWithOwnLimit();
    const billId = await bill120();
    const paymentId = paymentIdOf(await contribute(billId, "50.00"));
    const admin = await adminCookie();
    watchDerivationsAndLock(suite.db, "0000", anotherWriter);

    const res = await refundOn(billId, paymentId, { ...ask, ...byAdmin("0000") }, admin);

    expect(res.status).toBe(200);
    expect(await watchedOrder()).toEqual([]);
  });

  it("derives no key for a confirmation sent with a payment that was not a hand-keyed card", async () => {
    const refundOn = refundsWithOwnLimit();
    const billId = await bill120();
    const paymentId = paymentIdOf(await contribute(billId, "50.00"));
    const admin = await adminCookie();
    watchDerivationsAndLock(suite.db, "0000", anotherWriter);

    const res = await refundOn(
      billId,
      paymentId,
      { ...ask, manualConfirmed: true, ...byAdmin("0000") },
      admin,
    );

    expect(res.status).toBe(200);
    expect(await watchedOrder()).toEqual([]);
  });

  it("derives no key for an override the wrong-PIN limit refuses", async () => {
    const refundOn = refundsWithOwnLimit();
    const billId = await bill120();
    const paymentId = paymentIdOf(await contributeOnEarlierDay(billId, "50.00"));
    for (let i = 0; i < 4; i += 1) {
      expect((await refundOn(billId, paymentId, { ...ask, ...byAdmin("9999") })).status).toBe(401);
    }
    watchDerivationsAndLock(suite.db, "1234", anotherWriter);

    const res = await refundOn(billId, paymentId, { ...ask, ...byAdmin("1234") });

    expect(res.status).toBe(429);
    expect(await watchedOrder()).toEqual([]);
    expect(await refundRows(paymentId)).toEqual([]);
  });

  it("counts wrong override PINs sent at once as it counts them sent in turn", async () => {
    const refundOn = refundsWithOwnLimit();
    const billId = await bill120();
    const paymentId = paymentIdOf(await contributeOnEarlierDay(billId, "50.00"));

    const wrong = await Promise.all(
      Array.from({ length: 5 }, () => refundOn(billId, paymentId, { ...ask, ...byAdmin("9999") })),
    );
    const right = await refundOn(billId, paymentId, { ...ask, ...byAdmin("1234") });

    expect(wrong.map((res) => res.status).sort()).toEqual([401, 401, 401, 401, 429]);
    expect(right.status).toBe(429);
    expect(await refundRows(paymentId)).toEqual([]);
  });
});

describe("simplified invoice original HTTP requests", () => {
  it.each([true, false])(
    "keeps one original across repeated requests (already requested: %s)",
    async (queuedAtIssue) => {
      const billId = await bill120();
      const [device] = await suite.db.select().from(devices).where(eq(devices.id, venue.deviceId));
      if (!queuedAtIssue)
        await suite.db
          .update(devices)
          .set({ receiptPrinterId: null })
          .where(eq(devices.id, venue.deviceId));
      try {
        expect((await contribute(billId, "120.00")).status).toBe(200);
      } finally {
        await suite.db
          .update(devices)
          .set({ receiptPrinterId: device!.receiptPrinterId })
          .where(eq(devices.id, venue.deviceId));
      }
      const invoices = await saleOf(billId);
      const sale = invoices[0]!;
      const [profile] = await suite.db
        .select()
        .from(deviceProfiles)
        .where(eq(deviceProfiles.id, venue.profileId));
      await suite.db
        .update(deviceProfiles)
        .set({ capabilities: [...(profile!.capabilities as string[]), "print-receipt"] })
        .where(eq(deviceProfiles.id, venue.profileId));
      try {
        if (queuedAtIssue)
          await printSaleReceipt(
            { db: suite.db, backend },
            { ...venue.cfg, origin: deviceOrigin(venue.deviceId) },
            billId,
            "original",
          );
        const before = await inTx((tx) =>
          tx.select().from(printJobs).where(eq(printJobs.saleId, sale.id)),
        );
        const drawer = await suite.db.select().from(drawerOpens);
        const replies = await Promise.all([
          request("POST", `/api/sales/${billId}/receipt`),
          request("POST", `/api/sales/${billId}/receipt`),
        ]);
        expect(replies.map((response) => response.status)).toEqual([200, 200]);
        const requested = await inTx((tx) =>
          tx.select().from(printJobs).where(eq(printJobs.saleId, sale.id)),
        );
        if (queuedAtIssue) expect(requested).toEqual(before);
        else expect(requested.filter((job) => job.receiptCopy === false)).toHaveLength(1);
        expect((await request("POST", `/api/sales/${billId}/reprint`, {})).status).toBe(200);
        const jobs = await inTx((tx) =>
          tx.select().from(printJobs).where(eq(printJobs.saleId, sale.id)),
        );
        const originals = jobs.filter((job) => job.receiptCopy === false);
        const copies = jobs.filter((job) => job.receiptCopy === true);
        expect(originals).toHaveLength(1);
        expect(copies).toHaveLength(1);
        const marker = receiptLabelsFor(sale.locale).duplicate;
        expect(printedLines(originals[0]!.payload).join("\n")).not.toContain(marker);
        const copy = printedLines(copies[0]!.payload).join("\n");
        expect(copy).toContain(marker);
        const [series] = await suite.db
          .select(seriesWithNextNumber)
          .from(invoiceSeries)
          .where(eq(invoiceSeries.id, sale.seriesId));
        expect(copy).toContain(`${series!.code}/${sale.invoiceNumber}`);
        expect(await suite.db.select().from(drawerOpens)).toEqual(drawer);
        expect(await saleOf(billId)).toEqual(invoices);
        expect(fiscalRecordCount(billId)).toBe(1);
      } finally {
        await suite.db
          .update(deviceProfiles)
          .set({ capabilities: profile!.capabilities })
          .where(eq(deviceProfiles.id, venue.profileId));
      }
    },
  );
});

it("keeps cash and hand-keyed cards available while refusing reader collection with Payments Off", async () => {
  const billId = await bill120();
  const app = new Hono();
  mountTillApi(
    app,
    {
      admission: testTradingAdmission(),
      db: suite.db,
      backend,
      clock,
      cfg: venue.cfg,
      secureCookies: false,
      venueLocale: LOCALE,
      paymentsEnabled: false,
      cardProvider: new SimulatorPaymentProvider(suite.db),
    },
    quiet,
  );
  const path = `/api/working-orders/${billId}/payments`;
  const sendPayment = async (method: string, entry?: string) =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: venue.cookie },
      body: JSON.stringify(
        await observedPaymentBody(suite.db, path, {
          submissionId: randomUUID(),
          kind: "contribution",
          amount: "10.00",
          method,
          ...(entry ? { entry } : {}),
          applied: "10.00",
          tip: "0.00",
          ...(method === "cash" ? { tendered: "10.00" } : {}),
        }),
      ),
    });
  const refused = await sendPayment("card", "reader");
  expect(refused.status).toBe(409);
  expect(await refused.json()).toMatchObject({ error: { code: "module.disabled" } });
  expect(
    await inTx((tx) =>
      tx.select().from(billPayments).where(eq(billPayments.workingOrderId, billId)),
    ),
  ).toEqual([]);
  for (const [method, entry] of [
    ["cash", undefined],
    ["card", "manual"],
  ] as const) {
    const response = await sendPayment(method, entry);
    expect(response.status, JSON.stringify(await response.clone().json())).toBe(200);
    expect(await response.json()).toMatchObject({ outcome: "received" });
  }
});

it("files the placed bill's saved full invoice once when a reader payment is retried", async () => {
  const id = await tabWith("Steak");
  const [bill] = await inTx((tx) =>
    tx.select().from(workingOrders).where(eq(workingOrders.id, id)),
  );
  const savedRecipient = {
    taxId: "B12345674",
    legalName: "Customer SL",
    address: "2 Main Street, 28013 Madrid, Madrid",
    countryCode: "ES",
  };
  expect(
    await request("PUT", `/api/working-orders/${id}/invoice-choice`, {
      invoiceType: "F1",
      recipient: savedRecipient,
      revision: bill!.revision,
    }),
  ).toMatchObject({ status: 200 });
  expect(await request("POST", `/api/working-orders/${id}/place`, {})).toMatchObject({
    status: 200,
  });
  const body = {
    submissionId: randomUUID(),
    kind: "share",
    shareOf: 1,
    method: "card",
    entry: "reader",
    applied: "25.00",
    tip: "0.00",
    simulationOutcome: "captured",
  };

  const pay = () => request("POST", `/api/working-orders/${id}/payments`, body);
  const original = await pay();
  expect(original).toMatchObject({
    status: 200,
    json: {
      outcome: "received",
      invoice: {
        invoiceType: "F1",
        total: "25.00",
        recipient: savedRecipient,
        invoiceNumber: expect.any(String),
      },
    },
  });
  expect(await pay()).toMatchObject({
    status: 200,
    json: { outcome: "received", payment: withoutRefundNeeds(original.json.payment) },
  });
  expect(await saleOf(id)).toHaveLength(1);
  expect(fiscalRecordCount(id)).toBe(1);
});

describe("A1515 pay for items over HTTP", () => {
  /** A party's bill holding three salads on one line, then a paella. */
  async function threeSaladsAndPaella(): Promise<{ billId: string; partyId: string }> {
    const billId = await inTx(async (tx) => {
      const table = await createTable(tx, {
        label: `M-${randomUUID().slice(0, 8)}`,
        zoneId: venue.offers.zoneId,
      });
      const { tabId } = await openPartyTab(tx, venue.cfg, { tableId: table.id });
      await writeGroupedLines(tx, venue.cfg, tabId, [
        { menuItemId: offer("Salad"), quantity: "3" },
        { menuItemId: offer("Paella"), quantity: "1" },
      ]);
      return tabId;
    });
    const [row] = await inTx((tx) =>
      tx
        .select({ partyId: workingOrders.partyId })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId)),
    );
    return { billId, partyId: row!.partyId! };
  }

  it("previews, then takes, cash for one of three salads on a bill of their own", async () => {
    const { billId, partyId } = await threeSaladsAndPaella();
    const [salad] = await lineIdsOf(billId, [1]);
    const picks = [{ lineId: salad, quantity: "1" }];

    const preview = await request("POST", `/api/working-orders/${billId}/item-payments/preview`, {
      picks,
      method: "cash",
      tendered: "20.00",
    });
    expect(preview).toEqual({
      status: 200,
      json: {
        total: "12.00",
        applied: "12.00",
        tip: "0.00",
        change: "8.00",
        bill: expect.any(Object),
      },
    });

    const paid = await request("POST", `/api/working-orders/${billId}/item-payments`, {
      submissionId: randomUUID(),
      picks,
      partyId,
      expectedPartyRevision: await partyRevisionOf(billId),
      expectedEdits: [await inTx((tx) => readBillEditState(tx, billId))],
      method: "cash",
      tendered: "20.00",
      applied: "12.00",
      tip: "0.00",
    });

    expect(paid.status).toBe(200);
    const newBill = paid.json.billId as string;
    expect(paid.json.payment).toMatchObject({
      outcome: "received",
      payment: { method: "cash", applied: "12.00", change: "8.00" },
      balance: { workingOrderId: newBill, status: "settled", total: "12.00" },
    });
    expect(await statusOf(billId)).toBe("open");
    expect(await lineTotals(billId)).toEqual(["24.00", "35.00"]);
    expect(await lineTotals(newBill)).toEqual(["12.00"]);
    expect(await paymentRows(billId)).toEqual([]);
  });

  it("checks a reader payment from the original bill without moving the dishes again", async () => {
    const { billId, partyId } = await threeSaladsAndPaella();
    await inTx(async (tx) => {
      await fireAll(tx, venue.cfg, billId);
      await serveLine(tx, venue.cfg, billId, 1);
      await serveLine(tx, venue.cfg, billId, 2);
    });
    await printOrderForTest(
      { db: suite.db, backend, clock, admission: testTradingAdmission() },
      { ...venue.cfg, origin: deviceOrigin(venue.deviceId) },
      billId,
      venue.staffId,
    );
    const [salad] = await lineIdsOf(billId, [1]);
    const submissionId = randomUUID();
    const paid = await request("POST", `/api/working-orders/${billId}/item-payments`, {
      submissionId,
      picks: [{ lineId: salad, quantity: "1" }],
      partyId,
      expectedPartyRevision: await partyRevisionOf(billId),
      expectedEdits: [await inTx((tx) => readBillEditState(tx, billId))],
      method: "card",
      entry: "reader",
      applied: "12.00",
      tip: "0.00",
    });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const sourceId = (paid.json.sourceBalance as { workingOrderId: string }).workingOrderId;
    const newBill = paid.json.billId as string;
    expect(sourceId).toBe(billId);
    expect(newBill).not.toBe(billId);
    expect(await lineTotals(billId)).toEqual(["24.00", "35.00"]);
    expect(await lineTotals(newBill)).toEqual(["12.00"]);
    const checked = await request(
      "POST",
      `/api/working-orders/${billId}/payments/${submissionId}/check`,
    );
    expect(checked.json).toEqual({
      outcome: "received",
      billId: newBill,
      sourceId: billId,
    });
    expect(await lineTotals(billId)).toEqual(["24.00", "35.00"]);
    expect(await lineTotals(newBill)).toEqual(["12.00"]);
  });

  it("refuses a tip on a cash payment for items, moving no dish, though card takes it", async () => {
    await setTipsForTest(suite.db, true);
    onTestFinished(() => setTipsForTest(suite.db, false));
    const { billId, partyId } = await threeSaladsAndPaella();
    const [salad] = await lineIdsOf(billId, [1]);
    const jobsBefore = drawerJobCount();
    const paymentsBefore = billPaymentCount();
    const ask = async () => ({
      submissionId: randomUUID(),
      picks: [{ lineId: salad, quantity: "1" }],
      partyId,
      expectedPartyRevision: await partyRevisionOf(billId),
      expectedEdits: [await inTx((tx) => readBillEditState(tx, billId))],
      addedTip: "1.00",
      applied: "12.00",
      tip: "1.00",
    });
    const path = `/api/working-orders/${billId}/item-payments`;

    const refused = await request("POST", path, {
      ...(await ask()),
      method: "cash",
      tendered: "20.00",
    });

    expect(refused).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "addedTip" } },
    });
    expect(await lineTotals(billId)).toEqual(["36.00", "35.00"]);
    expect(billPaymentCount()).toBe(paymentsBefore);
    expect(drawerJobCount()).toBe(jobsBefore);

    const card = await request("POST", path, { ...(await ask()), method: "card" });

    expect(card.status).toBe(200);
    expect(card.json.payment).toMatchObject({ payment: { method: "card", tip: "1.00" } });
  });

  it("refuses picks that are not a list of line ids by the field it names", async () => {
    const { billId } = await threeSaladsAndPaella();

    const refused = await request("POST", `/api/working-orders/${billId}/item-payments`, {
      submissionId: randomUUID(),
      picks: [{ lineId: "line 1" }],
      expectedEdits: [],
      method: "cash",
      tendered: "20.00",
      applied: "12.00",
      tip: "0.00",
    });

    expect(refused).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "picks" } },
    });
    expect(await lineTotals(billId)).toEqual(["36.00", "35.00"]);
  });

  it("refuses invalid item picks and a disabled tip without changing the bill", async () => {
    const { billId } = await threeSaladsAndPaella();
    const other = await threeSaladsAndPaella();
    const [salad] = await lineIdsOf(billId, [1]);
    const [otherSalad] = await lineIdsOf(other.billId, [1]);
    const picked = { lineId: salad, quantity: "1" };
    const path = `/api/working-orders/${billId}/item-payments/preview`;
    for (const [picks, status, json] of [
      [null, 400, { code: "management.request_invalid", params: { field: "picks" } }],
      [[], 400, { code: "sale.empty_basket", params: {} }],
      [
        [picked, picked],
        400,
        { code: "tab.transfer_duplicate_line", params: { tabId: billId, lineNo: 1 } },
      ],
      [
        [{ lineId: otherSalad }],
        400,
        { code: "tab.line_not_found", params: { tabId: billId, lineId: otherSalad } },
      ],
      [
        [{ lineId: salad, quantity: "one" }],
        400,
        {
          code: "tab.transfer_quantity_invalid",
          params: { tabId: billId, lineNo: 1, quantity: "one" },
        },
      ],
    ] as const) {
      expect(await request("POST", path, { picks, method: "cash", tendered: "20.00" })).toEqual({
        status,
        json,
      });
    }
    for (const body of [
      { picks: [picked], method: "cash", tendered: "20.00", entry: "reader" },
      { picks: [picked], method: "card", entry: "manual" },
      { picks: [picked], method: "card", entry: null },
    ]) {
      expect(await request("POST", path, body)).toEqual({
        status: 400,
        json: { code: "management.request_invalid", params: { field: "entry" } },
      });
    }
    const unknown = randomUUID();
    expect(
      await request("POST", `/api/working-orders/${unknown}/item-payments/preview`, {
        picks: [picked],
        method: "card",
      }),
    ).toEqual({ status: 409, json: { code: "tab.not_open", params: { tabId: unknown } } });
    expect(
      await request("POST", path, {
        picks: [picked],
        method: "card",
        addedTip: "2.00",
      }),
    ).toEqual({
      status: 422,
      json: {
        code: "bill.tip_not_allowed",
        params: { workingOrderId: billId, chargeable: "12.00" },
      },
    });
    expect(await lineTotals(billId)).toEqual(["36.00", "35.00"]);
    expect(await lineTotals(other.billId)).toEqual(["36.00", "35.00"]);
  });

  it("refuses an empty or unpriceable item payment before moving a dish", async () => {
    const { billId, partyId } = await threeSaladsAndPaella();
    const [salad] = await lineIdsOf(billId, [1]);
    const path = `/api/working-orders/${billId}/item-payments`;
    const body = {
      submissionId: randomUUID(),
      picks: [{ lineId: salad, quantity: "1" }],
      partyId,
      expectedPartyRevision: await partyRevisionOf(billId),
      expectedEdits: [await inTx((tx) => readBillEditState(tx, billId))],
      method: "cash",
      tendered: "20.00",
      applied: "12.00",
      tip: "0.00",
    };
    for (const [patch, status, json] of [
      [{ picks: [] }, 400, { code: "sale.empty_basket", params: {} }],
      [
        { picks: [{ lineId: salad, quantity: "one" }] },
        400,
        {
          code: "tab.transfer_quantity_invalid",
          params: { tabId: billId, lineNo: 1, quantity: "one" },
        },
      ],
      [
        { partyId: "not an id" },
        400,
        { code: "management.request_invalid", params: { field: "partyId" } },
      ],
      [
        { method: "card" },
        400,
        { code: "management.request_invalid", params: { field: "tendered" } },
      ],
      [
        { entry: "reader" },
        400,
        { code: "management.request_invalid", params: { field: "entry" } },
      ],
    ] as const) {
      expect(await request("POST", path, { ...body, ...patch })).toEqual({ status, json });
    }
    expect(await lineTotals(billId)).toEqual(["36.00", "35.00"]);
  });

  it("rolls back dish moves for a removed machine and replays a recorded item payment", async () => {
    const { billId, partyId } = await threeSaladsAndPaella();
    const [salad] = await lineIdsOf(billId, [1]);
    const path = `/api/working-orders/${billId}/item-payments`;
    const body = {
      submissionId: randomUUID(),
      picks: [{ lineId: salad, quantity: "1" }],
      partyId,
      expectedPartyRevision: await partyRevisionOf(billId),
      expectedEdits: [await inTx((tx) => readBillEditState(tx, billId))],
      method: "card",
      otherCardMachineId: configuredMachine.id,
      externalRef: "OP-12",
      applied: "12.00",
      tip: "0.00",
    };
    const jobsBefore = drawerJobCount();
    const originalLines = await lineTotals(billId);
    expect(await request("POST", path, body)).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "otherCardMachineId" } },
    });
    expect(await lineTotals(billId)).toEqual(originalLines);
    expect(drawerJobCount()).toBe(jobsBefore);

    await configureOtherMachines([{ ...configuredMachine, paysInto: "other" }]);
    const paid = await request("POST", path, body);
    expect(paid.status).toBe(200);
    expect(paid.json.payment).toMatchObject({
      outcome: "received",
      payment: {
        externalProvider: "other",
        externalMachine: configuredMachine.name,
        externalRef: "OP-12",
      },
    });
    const settledBillId = paid.json.billId as string;
    await configureOtherMachines([]);
    const replay = await request("POST", path, body);
    expect(replay.status).toBe(200);
    expect(replay.json.billId).toBe(settledBillId);
    expect(replay.json.payment).toEqual(withoutRefundNeeds(paid.json.payment));
    expect(await paymentRows(settledBillId)).toHaveLength(1);
    expect(drawerJobCount()).toBe(jobsBefore + 1);
  });

  it("item payments keep a hand-keyed card's operation number and machine", async () => {
    const { billId, partyId } = await threeSaladsAndPaella();
    const [salad] = await lineIdsOf(billId, [1]);

    const paid = await request("POST", `/api/working-orders/${billId}/item-payments`, {
      submissionId: randomUUID(),
      picks: [{ lineId: salad, quantity: "1" }],
      partyId,
      expectedPartyRevision: await partyRevisionOf(billId),
      expectedEdits: [await inTx((tx) => readBillEditState(tx, billId))],
      method: "card",
      externalRef: "4471",
      externalProvider: "other",
      externalMachine: "  Patio  ",
      applied: "12.00",
      tip: "0.00",
    });

    expect(paid.status).toBe(200);
    expect(paid.json.payment).toMatchObject({
      outcome: "received",
      payment: {
        method: "card",
        entry: "manual",
        externalRef: "4471",
        externalProvider: "other",
        externalMachine: "Patio",
      },
    });
  });

  it.each([
    [
      "item payments refuse which-machine details for cash",
      { method: "cash", tendered: "20.00", externalProvider: "other" },
      "externalProvider",
    ],
    [
      "item payments refuse an operation number for a reader card",
      { method: "card", entry: "reader", externalRef: "4471" },
      "externalRef",
    ],
  ] as const)("%s", async (_, pay, field) => {
    const { billId, partyId } = await threeSaladsAndPaella();
    const [salad] = await lineIdsOf(billId, [1]);

    const refused = await request("POST", `/api/working-orders/${billId}/item-payments`, {
      submissionId: randomUUID(),
      picks: [{ lineId: salad, quantity: "1" }],
      partyId,
      expectedPartyRevision: await partyRevisionOf(billId),
      expectedEdits: [await inTx((tx) => readBillEditState(tx, billId))],
      applied: "12.00",
      tip: "0.00",
      ...pay,
    });

    expect(refused).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field } },
    });
    expect(await lineTotals(billId)).toEqual(["36.00", "35.00"]);
  });
});
