import { insertTabRound, priceTabRound } from "./working-order-open.js";
import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { readBillEditState } from "./bill-editing.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import {
  devices,
  kitchenStations,
  withTransaction,
  floorZones,
  personRoles,
  printJobs,
  roles,
  sales,
  taxpayer,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { ADJUSTMENT_ACTIONS } from "@waitron/adjustments";
import { hashPin, type BuiltInRoleKey } from "@waitron/identity";
import {
  CAPABILITY_FLAGS,
  type CapabilityFlag,
  type FormFactor,
  type ProfileAction,
} from "@waitron/layouts";
import { SimulatorPaymentProvider } from "@waitron/payments";
import {
  createDepartment,
  createServiceZone,
  setProfileServiceAccess,
} from "@waitron/venue-service";
import { mountDeviceLiveApi } from "./device-live-api.js";
import { createProblemReportStore } from "./problem-report-store.js";
import { useSetupStateDir } from "./testing/setup-state-dir.js";
import { mountProblemReportApi } from "./problem-report-api.js";
import { LiveEvents } from "./live-api.js";
import { clockStartUp } from "./clock-start-up.js";
import { mountScheduleApi } from "./schedule-api.js";
import { mountDeviceApi } from "./device-api.js";
import { DEVICE_COOKIE } from "./device-session.js";
import type { Logger } from "./logger.js";
import { createPairingMode } from "./pairing-mode.js";
import { mountTillApi } from "./till-api.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { serveLine } from "./testing/serve-line.js";
import { clockAt } from "./testing/deferred-close-fixture.js";
import { undeliveredSaleIds } from "./testing/undelivered-alerts.js";
import { receiptPrinter } from "./testing/venue-printing.js";
import {
  OPERATOR,
  departmentOf,
  counterOrder,
  order,
  placeByHand,
  revisionOf,
  seat,
  setupPartyVenue,
  type PartyVenue,
} from "./testing/party-venue.js";

// ROUTES executes action refusals; the inventory below classifies its remaining mounted routes.

const reportDir = useSetupStateDir();
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 120_000,
});

const noopLog: Logger = () => {};

let v: PartyVenue;
let app: Hono;
let stationId: string;
const people: Partial<Record<BuiltInRoleKey, string>> = {};

async function person(role: BuiltInRoleKey): Promise<string> {
  const known = people[role];
  if (known !== undefined) return known;
  const [row] = await seedPersons(suite.db, {
    displayName: `${role} ${randomUUID()}`,
    pinHash: hashPin("5555"),
    role,
  });
  people[role] = row!.id;
  return row!.id;
}

async function profile(capabilities: readonly string[], formFactor: FormFactor = "pos") {
  const [row] = await seedDeviceProfiles(suite.db, {
    name: `Profile ${randomUUID()}`,
    formFactor,
    capabilities: [...capabilities],
  });
  return row!.id;
}

/** The session cookie of `role` (or `personId`, whose PIN is 5555) signed in on a till whose
 * profile lists `capabilities`, and the device's id. */
async function signIn(
  capabilities: readonly string[],
  role: BuiltInRoleKey = "admin",
  personId?: string,
): Promise<{ cookie: string; deviceId: string }> {
  return signInOn(await profile(capabilities), role, personId);
}

async function signInOn(
  profileId: string,
  role: BuiltInRoleKey = "admin",
  personId?: string,
): Promise<{ cookie: string; deviceId: string }> {
  const device = await enrolDeviceForTest(suite.db, v.cfg, {
    name: `Till ${randomUUID()}`,
    profileId,
  });
  const login = await app.request("/api/session", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: `${DEVICE_COOKIE}=${device.deviceId}.${device.token}`,
    },
    body: JSON.stringify({ personId: personId ?? (await person(role)), pin: "5555" }),
  });
  expect(login.status).toBe(200);
  return {
    cookie: `${login.headers.get("set-cookie")!.split(";")[0]!}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`,
    deviceId: device.deviceId,
  };
}

/** A kitchen display bound to the station, whose profile lists `capabilities`. */
async function display(capabilities: readonly string[]): Promise<string> {
  const device = await enrolDeviceForTest(suite.db, v.cfg, {
    name: `Display ${randomUUID()}`,
    profileId: await profile(capabilities, "kds"),
    stationId,
  });
  return `${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
}

/** A kitchen display running a pass on every station and zone, whose profile lists `capabilities`. */
async function passDisplay(capabilities: readonly string[]): Promise<string> {
  const device = await enrolDeviceForTest(suite.db, v.cfg, {
    name: `Pass ${randomUUID()}`,
    profileId: await profile(capabilities, "kds"),
    kitchenScreen: { kind: "pass", stationIds: null, zoneIds: null },
  });
  return `${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
}

const allBut = (flag: CapabilityFlag) => CAPABILITY_FLAGS.filter((f) => f !== flag);

async function send(cookie: string, method: string, path: string, body?: unknown, on = app) {
  const response = await on.request(path, {
    method,
    headers: { cookie, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: (text === "" ? {} : JSON.parse(text)) as {
      error?: { code: string; params?: unknown };
    } & Record<string, unknown>,
  };
}

const forbidden = (action: string) => ({
  status: 403,
  error: { code: "device.forbidden_action", params: { action } },
});

const id = randomUUID();
const cash = { method: "cash", amount: "1.00" };
const billPayment = (method: "cash" | "card", entry?: "manual" | "reader") => ({
  kind: "contribution",
  method,
  ...(entry === undefined ? {} : { entry }),
  amount: "1.00",
  ...(method === "cash" ? { tendered: "1.00" } : {}),
  submissionId: randomUUID(),
  applied: "1.00",
  tip: "0.00",
});

const itemPayment = (method: "cash" | "card", entry?: "reader") => ({
  submissionId: randomUUID(),
  picks: [{ lineId: randomUUID() }],
  expectedEdits: [],
  method,
  ...(entry === undefined ? {} : { entry }),
  ...(method === "cash" ? { tendered: "1.00" } : {}),
  applied: "1.00",
  tip: "0.00",
});

type Row = readonly [
  method: string,
  path: string,
  /** The flag the session's profile lacks; it lists every other one. */
  lacking: ProfileAction,
  expected: { status: number; error: { code: string; params: unknown } },
  body?: unknown,
];

const ordering = (method: string, path: string): Row => [
  method,
  path,
  "take-orders",
  forbidden("take-orders"),
  method === "GET" || method === "DELETE" ? undefined : {},
];
const preparing = (method: string, path: string): Row => [
  method,
  path,
  "prepare-orders",
  forbidden("prepare-orders"),
  {},
];
const handingOver = (method: string, path: string): Row => [
  method,
  path,
  "hand-over-orders",
  forbidden("hand-over-orders"),
  {},
];

const ROUTES: readonly Row[] = [
  ordering("POST", "/api/address-lookup"),
  ["GET", `/api/device/stations/${id}/today`, "prepare-orders", forbidden("prepare-orders")],
  preparing("PUT", `/api/device/stations/${id}/today`),
  ordering("POST", "/api/working-orders"),
  ordering("POST", "/api/custom-item-approval"),
  ordering("PUT", `/api/working-orders/${id}`),
  ordering("DELETE", `/api/working-orders/${id}`),
  ordering("DELETE", `/api/working-orders/${id}/discounts/${id}`),
  ordering("POST", `/api/working-orders/${id}/take-offs/${id}/put-back`),
  ordering("PUT", `/api/working-orders/${id}/invoice-choice`),
  ordering("PUT", `/api/working-orders/${id}/receipt-language`),
  ordering("PUT", `/api/working-orders/${id}/label`),
  ordering("PUT", `/api/working-orders/${id}/dining`),
  ordering("POST", `/api/working-orders/${id}/place`),
  ordering("POST", `/api/working-orders/${id}/rounds`),
  ordering("POST", `/api/working-orders/${id}/lines/move-station`),
  ordering("PUT", `/api/working-orders/${id}/lines/1`),
  ordering("PATCH", `/api/working-orders/${id}/lines/1/course`),
  ordering("POST", `/api/working-orders/${id}/lines/send`),
  [
    "POST",
    `/api/working-orders/${id}/adjustments`,
    "take-orders",
    forbidden("take-orders"),
    {
      submissionId: randomUUID(),
      expectedRevision: 0,
      action: ADJUSTMENT_ACTIONS[0],
      lineId: null,
      reasonId: randomUUID(),
    },
  ],
  [
    "POST",
    `/api/working-orders/${id}/payments`,
    "take-orders",
    forbidden("take-orders"),
    {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "1.00",
      dining: "eat_in",
      basket: { lines: [] },
    },
  ],
  [
    "POST",
    `/api/working-orders/${id}/payments`,
    "take-cash",
    { status: 403, error: { code: "device.cash_not_allowed", params: {} } },
    billPayment("cash"),
  ],
  [
    "POST",
    `/api/working-orders/${id}/payments`,
    "take-orders",
    forbidden("take-orders"),
    { ...billPayment("cash"), ownReceipt: true, invoice: { invoiceType: "F2" } },
  ],
  [
    "POST",
    `/api/working-orders/${id}/payments`,
    "hand-keyed-card-payment",
    forbidden("hand-keyed-card-payment"),
    billPayment("card", "manual"),
  ],
  [
    "POST",
    `/api/working-orders/${id}/payments`,
    "integrated-card-payment",
    forbidden("pay"),
    billPayment("card", "reader"),
  ],
  [
    "POST",
    `/api/working-orders/${id}/item-payments`,
    "take-orders",
    forbidden("take-orders"),
    { ...itemPayment("cash"), invoice: { invoiceType: "F2" } },
  ],
  [
    "POST",
    `/api/working-orders/${id}/item-payments`,
    "take-cash",
    { status: 403, error: { code: "device.cash_not_allowed", params: {} } },
    itemPayment("cash"),
  ],
  [
    "POST",
    `/api/working-orders/${id}/item-payments`,
    "hand-keyed-card-payment",
    forbidden("hand-keyed-card-payment"),
    itemPayment("card"),
  ],
  [
    "POST",
    `/api/working-orders/${id}/item-payments`,
    "integrated-card-payment",
    forbidden("pay"),
    itemPayment("card", "reader"),
  ],
  [
    "POST",
    `/api/working-orders/${id}/payments/${id}/cancel`,
    "integrated-card-payment",
    forbidden("pay"),
    {},
  ],
  [
    "POST",
    `/api/working-orders/${id}/payments/${id}/attest`,
    "integrated-card-payment",
    forbidden("pay"),
    {},
  ],
  [
    "POST",
    `/api/working-orders/${id}/refunds/${id}/count`,
    "integrated-card-payment",
    forbidden("pay"),
    {},
  ],
  [
    "POST",
    `/api/working-orders/${id}/payments/${id}/count-paid`,
    "integrated-card-payment",
    forbidden("pay"),
    {},
  ],
  [
    "POST",
    `/api/working-orders/${id}/payments/${id}/replace`,
    "integrated-card-payment",
    forbidden("pay"),
    {},
  ],
  preparing("POST", `/api/orders/${id}/ready`),
  handingOver("POST", `/api/orders/${id}/collect`),
  ordering("POST", `/api/orders/${id}/start-now`),
  ordering("POST", `/api/orders/${id}/cancel-refunded`),
  ordering("GET", `/api/orders/collection/pause/${id}`),
  ordering("POST", "/api/orders/collection/pause"),
  ordering("POST", `/api/orders/${id}/reprint`),
  preparing("POST", `/api/ticket-items/${id}/advance`),
  preparing("POST", `/api/kitchen-notices/${id}/acknowledge`),
  [
    "POST",
    `/api/working-orders/${id}/payment-slip`,
    "print-receipt",
    forbidden("payment_slip"),
    {},
  ],
  ["POST", `/api/sales/${id}/receipt/retry`, "print-receipt", forbidden("receipt_retry"), {}],
  ["POST", `/api/sales/${id}/deliveries`, "print-receipt", forbidden("invoice_delivery"), {}],
  [
    "POST",
    `/api/transactions/${id}/deliveries`,
    "print-receipt",
    forbidden("invoice_delivery"),
    {},
  ],
  [
    "POST",
    `/api/transactions/${id}/deliveries/${id}/to-receipt`,
    "print-receipt",
    forbidden("invoice_delivery_to_receipt"),
    {},
  ],
  ordering("POST", `/api/transactions/${id}/full-invoice/preview`),
  ordering("POST", `/api/transactions/${id}/full-invoice`),
  [
    "POST",
    `/api/transactions/${id}/receipt-print/retry`,
    "print-receipt",
    forbidden("receipt_retry"),
    {},
  ],
  [
    "POST",
    `/api/sales/${id}/deliveries/${id}/to-receipt`,
    "print-receipt",
    forbidden("invoice_delivery_to_receipt"),
    {},
  ],
  ["POST", `/api/sales/${id}/receipt`, "print-receipt", forbidden("receipt"), {}],
  ["POST", `/api/sales/${id}/reprint`, "print-receipt", forbidden("reprint"), {}],
  ["POST", "/api/drawer/open", "open-cash-drawer", forbidden("drawer_open"), {}],
  ["POST", "/api/drawer/entries", "open-cash-drawer", forbidden("open-cash-drawer"), {}],
  ["POST", "/api/waiter-float/take", "open-cash-drawer", forbidden("open-cash-drawer"), {}],
  ["POST", "/api/waiter-float/start", "open-cash-drawer", forbidden("open-cash-drawer"), {}],
  ["POST", "/api/waiter-float/count", "open-cash-drawer", forbidden("open-cash-drawer"), {}],
  ["POST", "/api/waiter-float/recount", "open-cash-drawer", forbidden("open-cash-drawer"), {}],
  ["POST", "/api/waiter-float/finish", "open-cash-drawer", forbidden("open-cash-drawer"), {}],
  ["GET", "/api/drawer/close", "open-cash-drawer", forbidden("open-cash-drawer"), undefined],
  ["POST", "/api/drawer/close/count", "open-cash-drawer", forbidden("open-cash-drawer"), {}],
  [
    "POST",
    `/api/drawer/close/${id}/recount`,
    "open-cash-drawer",
    forbidden("open-cash-drawer"),
    {},
  ],
  ["POST", `/api/drawer/close/${id}/finish`, "open-cash-drawer", forbidden("open-cash-drawer"), {}],
  [
    "POST",
    `/api/working-orders/${id}/close-deferred`,
    "close-deferred",
    forbidden("close-deferred"),
    {},
  ],
  ordering("POST", `/api/working-orders/${id}/copied-bill-answer`),
  ordering("GET", `/api/tables/${id}/seat-booking`),
  ordering("POST", `/api/tables/${id}/seat`),
  ordering("POST", `/api/tables/${id}/move-delivery`),
  ordering("GET", `/api/tables/${id}/move-booking`),
  ordering("POST", `/api/tables/${id}/move-booking`),
  ordering("PATCH", `/api/bookings/${id}`),
  ordering("POST", `/api/bookings/${id}/cancel`),
  ordering("POST", `/api/tables/${id}/today/move`),
  ordering("POST", `/api/tables/${id}/today/rotate`),
  ordering("POST", `/api/tables/${id}/today/take-off`),
  ordering("POST", `/api/tables/${id}/today/put-back`),
  ordering("POST", `/api/tables/${id}/today/place`),
  ordering("POST", `/api/tables/${id}/today/seats`),
  ordering("POST", `/api/tables/${id}/today/back`),
  ordering("POST", `/api/tables/${id}/today/mark-moved`),
  ordering("POST", `/api/tables/${id}/today/leave-here`),
  ordering("POST", `/api/tables/${id}/today/merge`),
  ordering("POST", `/api/tables/${id}/today/split-off`),
  ordering("POST", `/api/tables/${id}/today/name`),
  ordering("GET", `/api/zones/${id}/today/layout-warnings`),
  ordering("POST", `/api/zones/${id}/today/reset`),
  ordering("POST", `/api/zones/${id}/today/update-layout`),
  ordering("POST", `/api/parties/${id}/finish`),
  ordering("POST", `/api/parties/${id}/finish/preview`),
  ordering("POST", `/api/parties/${id}/bill-request`),
  ordering("GET", "/api/tables/guest-orders"),
  ordering("POST", `/api/tables/${id}/guest-job/answer`),
  ordering("POST", `/api/tables/${id}/warnings/${id}/snooze`),
  ordering("POST", `/api/tables/${id}/warnings/quiet_table/checked`),
  ordering("PUT", `/api/parties/${id}/name`),
  ordering("POST", `/api/parties/${id}/bills`),
  ordering("PUT", `/api/bills/${id}/name`),
  ordering("PUT", `/api/parties/${id}/guests`),
  ordering("POST", `/api/parties/${id}/move`),
  ordering("POST", `/api/parties/${id}/join`),
  ordering("POST", `/api/parties/${id}/split-table`),
  ordering("POST", `/api/parties/${id}/drafts/${id}/split`),
  ordering("POST", `/api/parties/${id}/groups`),
  ordering("POST", `/api/parties/${id}/groups/move`),
  ordering("POST", `/api/parties/${id}/groups/split-line`),
  ordering("POST", `/api/parties/${id}/groups/fire-line`),
  ordering("PUT", `/api/parties/${id}/groups/order`),
  ordering("POST", `/api/parties/${id}/groups/${id}/fire`),
  ordering("POST", `/api/parties/${id}/groups/${id}/snooze`),
  ordering("POST", `/api/parties/${id}/groups/${id}/unsnooze`),
  preparing("POST", `/api/parties/${id}/groups/${id}/ready`),
  handingOver("POST", `/api/parties/${id}/groups/${id}/served`),
  handingOver("POST", `/api/parties/${id}/served`),
  handingOver("POST", `/api/parties/${id}/unserved`),
  ordering("PUT", `/api/parties/${id}/drafts`),
  ordering("POST", `/api/parties/${id}/drafts/custom-item`),
  ordering("POST", `/api/parties/${id}/drafts/${id}/take-over`),
  ordering("POST", `/api/parties/${id}/drafts/${id}/submit`),
  ordering("POST", `/api/parties/${id}/drafts/${id}/discard`),
  ordering("POST", `/api/parties/${id}/bills/${id}/recall`),
  ordering("POST", `/api/parties/${id}/unpaid-departure`),
  ordering("POST", `/api/parties/${id}/end-meal`),
  ordering("GET", `/api/bills/${id}/close-without-paying`),
  ordering("POST", `/api/bills/${id}/close-without-paying`),
  ordering("POST", `/api/bills/${id}/merge`),
  ordering("POST", `/api/bills/${id}/close`),
  ordering("POST", `/api/bills/${id}/move-dishes`),
  ordering("POST", `/api/bills/${id}/move`),
];

/** The till's routes, reading the time from `clock`. */
function tillApp(clock: PartyVenue["clock"]): Hono {
  const mounted = new Hono();
  mountTillApi(
    mounted,
    {
      admission: testTradingAdmission(),
      db: suite.db,
      backend: v.backend,
      clock,
      cfg: v.cfg,
      secureCookies: false,
      venueLocale: v.cfg.locale,
      cardProvider: new SimulatorPaymentProvider(suite.db),
    },
    noopLog,
  );
  return mounted;
}

const sessions = new Map<ProfileAction, string>();
const displayCookies = new Map<ProfileAction, string>();

beforeAll(async () => {
  v = await setupPartyVenue(suite.db);
  app = tillApp(v.clock);
  mountDeviceApi(
    app,
    { db: suite.db, cfg: v.cfg, secureCookies: false, pairingMode: createPairingMode() },
    noopLog,
  );
  const [station] = await suite.db
    .insert(kitchenStations)
    .values({ name: `Grill ${randomUUID()}` })
    .returning({ id: kitchenStations.id });
  stationId = station!.id;
  for (const [, path, lacking] of ROUTES) {
    if (path.startsWith("/api/device/")) {
      if (!displayCookies.has(lacking)) displayCookies.set(lacking, await display(allBut(lacking)));
    } else if (!sessions.has(lacking)) {
      sessions.set(lacking, (await signIn(allBut(lacking))).cookie);
    }
  }
}, 120_000);

type DeviceProof =
  | "matching request (source)"
  | "device cookie (source)"
  | "session device (source)"
  | "public"
  | "matching request (tested)";
type RouteGroup = {
  proof: DeviceProof;
  actions: readonly ProfileAction[];
  basis: string;
  routes: readonly string[];
};

// Action cases name their behavioral receipt; the inventory walk checks the declared device proof.
const EXTERNAL_ACTION_ROUTES: readonly RouteGroup[] = [
  {
    proof: "matching request (tested)",
    actions: ["print-receipt", "open-cash-drawer", "integrated-card-payment"],
    basis: "This file: choosing equipment or returning to the profile default",
    routes: ["PUT /api/device/equipment"],
  },
  {
    proof: "matching request (source)",
    actions: ["take-cash", "integrated-card-payment", "hand-keyed-card-payment"],
    basis: 'This file: "refuses guest Pay without a payment action or permission"',
    routes: ["POST /api/tables/:id/guest-job/pay"],
  },
  {
    proof: "matching request (source)",
    actions: ["take-cash", "integrated-card-payment", "hand-keyed-card-payment"],
    basis:
      'Any payment action. guest-split.test.ts: "changes who is left on a till that takes payments but not orders, not the other way"',
    routes: ["POST /api/working-orders/:id/guest-split"],
  },
  {
    proof: "session device (source)",
    actions: ["take-orders", "take-cash", "integrated-card-payment", "hand-keyed-card-payment"],
    basis:
      'Its writes are always undone; on a printed bill take-orders or any payment action, and take-orders with an invoice choice. This file: "previews it the same way, writing nothing", "refuses Pay for items\' preview on a printed bill on a till that neither takes orders nor takes payment" and "refuses an invoice choice with Pay for items on a till without take-orders, even on a bill already reopened, writing nothing"',
    routes: ["POST /api/working-orders/:id/item-payments/preview"],
  },
  {
    proof: "matching request (source)",
    actions: [
      "take-orders",
      "take-cash",
      "integrated-card-payment",
      "hand-keyed-card-payment",
      "print-receipt",
    ],
    basis:
      'Take-orders or any payment action; take-orders to stop dishes, and without it an unserved-dishes refusal answers `canStop` false; take-orders to name a table or the counter for the reopened bill. This file: "reopens a printed bill on a till that takes payments but not orders", "tells a till without take-orders that it cannot stop a printed bill\'s unserved dishes", "refuses Stop these dishes and reopen on a till without take-orders, writing nothing", "refuses Reopen bill on a till that neither takes orders nor takes payment, writing nothing", "refuses Reopen naming a table on a till without take-orders, filing nothing" and "refuses Reopen naming the counter on a till without take-orders, filing nothing". print-receipt never refuses: the credit of the bill\'s receipt is queued only when the profile allows print-receipt; split-after-print.test.ts: "files the credit but prints nothing on a till that may not print receipts"',
    routes: ["POST /api/working-orders/:id/split-after-print"],
  },
  {
    proof: "matching request (source)",
    actions: ["take-orders", "take-cash", "integrated-card-payment", "hand-keyed-card-payment"],
    basis:
      'Paying 0.00 to close a first bill with nothing left to pay: take-orders, or without it the payment\'s own action and `payment.take`. take-payment-permission.test.ts: "closes %s for a person who may not take payments, on a till that takes none" and "asks for a payment\'s rights on a till without take-orders"',
    routes: ["POST /api/working-orders/:id/payments"],
  },
  {
    proof: "matching request (source)",
    actions: ["take-orders", "take-cash", "integrated-card-payment", "hand-keyed-card-payment"],
    basis:
      'Take-orders or any payment action. This file: "reopens a closed bill in place on a till with any one of these actions" and "refuses reopening a closed bill in place on a till that neither takes orders nor takes payment, writing nothing"',
    routes: ["POST /api/working-orders/:id/reopen"],
  },
  {
    proof: "matching request (source)",
    actions: ["take-orders", "take-cash", "integrated-card-payment", "hand-keyed-card-payment"],
    basis:
      'Take-orders or any payment action, as Reopen. reopened-bill-read.test.ts: "is refused, as Reopen is, on a till that neither takes orders nor takes payment"',
    routes: ["GET /api/working-orders/:id/reopening"],
  },
  {
    proof: "matching request (source)",
    actions: [
      "take-orders",
      "take-cash",
      "integrated-card-payment",
      "hand-keyed-card-payment",
      "print-receipt",
    ],
    basis:
      'Take-orders or any payment action, as Reopen. print-receipt never refuses: without it Print queues no job. This file: "closes a reopened bill with no changes on a till with any one of these actions", "refuses closing a reopened bill on a till that neither takes orders nor takes payment, filing nothing", "closes a changed bill with Print on a till without print-receipt, queueing no print job and listing the correction" and "passes Email on a reopened bill, on a till without print-receipt but with %s, to the route\'s own checks"',
    routes: ["POST /api/working-orders/:id/close-reopened"],
  },
  {
    proof: "matching request (source)",
    actions: ["clock-in"],
    basis: 'till-clock-api.test.ts: "rejects a profile without clock-in on"',
    routes: [
      "GET /api/clock/state",
      "POST /api/clock/in",
      "POST /api/clock/out",
      "POST /api/clock/break-start",
      "POST /api/clock/break-end",
      "POST /api/clock/department",
    ],
  },
  {
    proof: "matching request (source)",
    actions: ["clock-in"],
    basis:
      'till-attendance-api.test.ts: "rejects a profile without clock-in on"; till-hours-api.test.ts: "refuses changed profile admission without revealing hours"',
    routes: [
      "GET /api/attendance/inbox",
      "GET /api/attendance/hours",
      "GET /api/attendance/day",
      "GET /api/attendance/commands/:commandId",
      "POST /api/attendance/commands",
    ],
  },
  {
    proof: "matching request (source)",
    actions: ["clock-in"],
    basis: 'till-attendance-api.test.ts: "requires a clock-in device and manager permission on"',
    routes: [
      "GET /api/attendance/manager/lookups",
      "GET /api/attendance/manager/queue",
      "GET /api/attendance/manager/day",
      "POST /api/attendance/manager/commands",
      "POST /api/attendance/manager/approve-days",
    ],
  },
  {
    proof: "matching request (source)",
    actions: ["take-orders"],
    basis:
      'till-api.kitchen-note.test.ts: "refuses profiles without take-orders for %s reads and writes"',
    routes: [
      "GET /api/working-orders/:id/kitchen-note",
      "PUT /api/working-orders/:id/kitchen-note",
      "GET /api/parties/:id/kitchen-note",
      "PUT /api/parties/:id/kitchen-note",
    ],
  },
  {
    proof: "matching request (source)",
    actions: ["take-orders"],
    basis: 'till-api.allergy.test.ts: "checks device, profile action and admission for"',
    routes: [
      "GET /api/parties/:id/allergy",
      "PUT /api/parties/:id/allergy",
      "POST /api/parties/:id/allergy/send-preview",
    ],
  },
  {
    proof: "matching request (source)",
    actions: ["take-orders"],
    basis: 'till-api.allergy-move.test.ts: "preview checks current action authority"',
    routes: ["POST /api/bills/:id/move/allergy-preview"],
  },
  {
    proof: "matching request (source)",
    actions: ["take-orders"],
    basis:
      'line-cancel-api.test.ts: "requires take-orders for %s and permits it once restored" and "checks Counter take-orders, admission and zone for %s before acting"',
    routes: [
      "GET /api/parties/:id/lines/:lineId/cancellation",
      "POST /api/parties/:id/lines/:lineId/cancel-item",
      "GET /api/working-orders/:id/lines/:lineId/cancellation",
      "POST /api/working-orders/:id/lines/:lineId/cancel-item",
    ],
  },
  {
    proof: "matching request (source)",
    actions: ["take-orders"],
    basis:
      'cancel-items-api.test.ts: "refuses a device whose profile cannot take orders, and admits it again"',
    routes: ["POST /api/parties/:id/cancel-items"],
  },
  {
    proof: "matching request (source)",
    actions: ["take-orders"],
    basis: 'line-cancel-api.test.ts: "returns only visible full voids for Make now"',
    routes: ["GET /api/make-now/cancellations"],
  },
  {
    proof: "matching request (source)",
    actions: ["take-orders"],
    basis:
      'department-transfer-api.test.ts: "refuses ${action} without the take-orders profile action"; reads are source-only',
    routes: [
      "GET /api/department-transfers/destinations",
      "GET /api/department-transfers/incoming",
      "GET /api/department-transfers/sent",
      "GET /api/department-transfers/:id",
      "GET /api/working-orders/:id/department-transfers",
      "POST /api/working-orders/:id/department-transfers",
      "POST /api/department-transfers/:id/allergy-preview",
      "POST /api/department-transfers/:id/accept",
      "POST /api/department-transfers/:id/decline",
      "POST /api/department-transfers/:id/withdraw",
    ],
  },
  {
    proof: "matching request (source)",
    actions: [
      "print-receipt",
      "take-orders",
      "take-cash",
      "hand-keyed-card-payment",
      "integrated-card-payment",
    ],
    basis:
      'Print-receipt, take-orders or any payment action. This file: "refuses %s, an email, on a till that neither prints receipts nor takes payments or orders" and "passes %s, an email, on a till with only %s, to the route\'s own checks"; the POST deliveries routes ask the same for an email and print-receipt for a print',
    routes: [
      "POST /api/sales/:id/deliveries/:deliveryId/retry",
      "POST /api/transactions/:saleId/deliveries/:deliveryId/retry",
    ],
  },
  {
    proof: "matching request (source)",
    actions: ["print-receipt"],
    basis:
      'transaction-receipt-api.test.ts: "GET needs a session but no print action; POST requires print-receipt"; tender-refund-receipt-api.test.ts: "GET needs no payment or print capability while POST requires print-receipt"',
    routes: [
      "POST /api/transactions/:saleId/reprint",
      "POST /api/tender-refunds/:refundId/reprint",
    ],
  },
  {
    proof: "matching request (source)",
    actions: ["take-cash", "hand-keyed-card-payment", "integrated-card-payment"],
    basis:
      'A bill refund checks the original tender or the cash payout; tender-refund-api.test.ts: "%s creation and retry require the tender\'s current capability"',
    routes: [
      "POST /api/working-orders/:id/payments/:paymentId/refunds",
      "POST /api/tender-refunds/:refundId/retry",
    ],
  },
  {
    proof: "matching request (source)",
    actions: ["take-cash", "hand-keyed-card-payment", "integrated-card-payment", "print-receipt"],
    basis:
      'A bill refund checks the original tender or the cash payout; tender-refund-api.test.ts: "%s creation and retry require the tender\'s current capability". print-receipt never refuses: a leg that gives a correction\'s last money back files the corrective and queues its receipt only when the profile allows print-receipt; invoice-correction-api.test.ts: "files the corrective when Refund a payment\'s card leg gives the last money back but prints nothing on a till that cannot print receipts"',
    routes: ["POST /api/transactions/:saleId/refunds"],
  },
  {
    proof: "matching request (source)",
    actions: ["take-cash", "print-receipt"],
    basis:
      'Cash only: withCorrectionAccess asks for a profile that takes cash, as POST /api/transactions/:saleId/refunds does for a cash payment; invoice-correction-api.test.ts: "refuses a till whose profile cannot take cash, writing nothing, and gives cash once it can". print-receipt never refuses: the leg that files the corrective queues its receipt only when the profile allows print-receipt; invoice-correction-api.test.ts: "files the corrective on the last cash leg but prints nothing on a till that cannot print receipts"',
    routes: ["POST /api/invoice-corrections/:id/cash"],
  },
  {
    proof: "matching request (source)",
    actions: ["take-cash", "hand-keyed-card-payment", "integrated-card-payment", "print-receipt"],
    basis:
      'Conditional on the way chosen: cash needs take-cash, a separate terminal hand-keyed-card-payment, a card reader integrated-card-payment (refused as action pay), as POST /api/transactions/:saleId/refunds checks the payment it gives back; give-back.test.ts: "refuses a profile that takes no cash, a till outside the receipt\'s zone and a kitchen screen, writing nothing", "refuses a profile that may not take hand-keyed cards, writing nothing" and "refuses a profile that may not take reader cards, writing nothing, and sends once it may". print-receipt never refuses: the corrective a give-back files queues its receipt only when the profile allows print-receipt; give-back.test.ts: "files the corrective of a terminal give-back but prints nothing on a till that cannot print receipts"',
    routes: ["POST /api/transactions/:saleId/give-back"],
  },
  {
    proof: "matching request (source)",
    actions: [],
    basis:
      "Putting an existing booking payment on a bill takes no new money and leaves even an exact bill open. See booking-advance-take-off.test.ts E3.",
    routes: ["POST /api/working-orders/:id/booking-payments"],
  },
  {
    proof: "matching request (source)",
    actions: ["take-cash", "hand-keyed-card-payment", "integrated-card-payment"],
    basis:
      'Conditional on the way chosen, as POST /api/transactions/:saleId/give-back checks it: the preview writes nothing but refuses the same way; give-back.test.ts: "refuses a preview of cash on a profile that takes no cash, writing nothing, and previews it on one that does"',
    routes: ["POST /api/transactions/:saleId/give-back/preview"],
  },
  {
    proof: "matching request (source)",
    actions: ["print-receipt"],
    basis:
      'File now files the corrective for money its refunds already gave back; it moves no money and opens no drawer. print-receipt never refuses: the corrective\'s receipt is queued only when the profile allows print-receipt; invoice-correction-api.test.ts: "File now files the corrective but prints nothing on a till that cannot print receipts"; zones and admission: invoice-correction-api.test.ts "refuses a till outside the invoice\'s zone, writing nothing, and files and closes once the zone is its own"',
    routes: ["POST /api/invoice-corrections/:id/file"],
  },
  {
    proof: "matching request (source)",
    actions: ["print-receipt"],
    basis:
      'Change customer files a corrective full invoice changing no amount: it moves no money and opens no drawer. print-receipt never refuses: the corrective goes only a way the device is offered now (checkCorrectiveDelivery), and with none chosen and none offered it is filed and recorded unsent; customer-change.test.ts: "files the corrective and records it unsent when the till has no way to send it" and "refuses a way to send the corrective the till is not offered, writing nothing". Zones and admission through checkAccess; customer-change.test.ts: "refuses a till whose profile does not serve the invoice\'s zone, writing nothing"',
    routes: ["POST /api/transactions/:saleId/customer-change"],
  },
  {
    proof: "matching request (source)",
    actions: ["print-receipt"],
    basis:
      'Only when the bill needs paper: a full invoice staged for A4 or email prints nothing and is not refused; meal-end-api.test.ts: "refuses a till whose profile may not print receipts, issuing nothing, when the bill needs paper" and "issues a full invoice staged for email on a till whose profile may not print receipts"',
    routes: ["POST /api/parties/:id/end-meal"],
  },
  {
    proof: "device cookie (source)",
    actions: ["prepare-orders"],
    basis:
      "Own \"refuses the display's\" cases; device-levers.test.ts additionally owns the Runs the pass refusals; display work, not a person's session",
    routes: [
      "POST /api/device/kitchen-notices/:id/acknowledge",
      "POST /api/device/ticket-items/:id/advance",
      "POST /api/device/orders/:id/ready",
      "POST /api/device/parties/:id/groups/:gid/ready",
    ],
  },
  {
    proof: "device cookie (source)",
    actions: ["take-orders"],
    basis:
      "device-api.test.ts; requireKitchenDisplay in device-api.ts; station-screen scope also applies",
    routes: ["POST /api/device/working-orders/:id/lines/move-station"],
  },
  {
    proof: "device cookie (source)",
    actions: ["prepare-orders"],
    basis:
      "device-api.pass.test.ts; releasePassItems also checks the run-the-pass screen flag. Outside a shared display, the request also needs a session matching that device.",
    routes: ["POST /api/device/pass-screen/release"],
  },
];

const ACTIONLESS_ROUTES: readonly RouteGroup[] = [
  {
    proof: "matching request (source)",
    actions: [],
    basis: "A separate-terminal notice moves no money. See give-back-overpaid-close.test.ts.",
    routes: [
      "POST /api/transactions/:saleId/terminal-refund",
      "POST /api/working-orders/:billId/terminal-refund",
    ],
  },
  {
    proof: "matching request (source)",
    actions: [],
    basis: "Checking a payment needs no reader capability. See bill-payments-api.test.ts.",
    routes: ["POST /api/working-orders/:id/payments/:submissionId/check"],
  },
  {
    proof: "matching request (source)",
    actions: [],
    basis: "Checking a refund needs no reader capability. See counted-refunds.test.ts.",
    routes: ["POST /api/working-orders/:id/refunds/:refundId/check"],
  },
  {
    proof: "matching request (source)",
    actions: [],
    basis:
      "A waiter reads their own cash float from any device with their session and matching device proof.",
    routes: ["GET /api/waiter-float"],
  },
  {
    proof: "public",
    actions: [],
    basis:
      "Bootstrap/lock-screen information: no selling action. till-session-routes.ts; device-api.ts development-only switcher.",
    routes: ["GET /api/till", "GET /api/staff", "GET /api/locales", "GET /api/dev/devices"],
  },
  {
    proof: "public",
    actions: [],
    basis:
      "Join bootstrap checks the pairing window and rate limit. The window read only reports whether it is open. Status checks the pending join token. device-api.test.ts.",
    routes: [
      "POST /api/device/join",
      "GET /api/device/join/window",
      "GET /api/device/join/status",
      "POST /api/device/join/withdraw",
    ],
  },
  {
    proof: "public",
    actions: [],
    basis:
      "Logout clears even a missing/invalid session cookie; no device proof or action. till-api.sign-in.test.ts.",
    routes: ["DELETE /api/session"],
  },
  {
    proof: "device cookie (source)",
    actions: [],
    basis:
      "The lock screen proves the device for PIN sign-in, recovery and the visit roster. Only operator sign-in checks admission. till-api.session-pin.test.ts.",
    routes: [
      "POST /api/session",
      "POST /api/session/visit",
      "GET /api/session/visit/staff",
      "POST /api/session/pin-recovery/request",
      "POST /api/session/pin-recovery/check",
      "POST /api/session/pin-recovery/complete",
    ],
  },
  {
    proof: "device cookie (source)",
    actions: [],
    basis:
      "Device identity, equipment and screen reads/housekeeping are not cooking or selling. device-api.ts; station/pass reads additionally check their screen and signed-in person where required.",
    routes: [
      "GET /api/live/events",
      "GET /api/device/me",
      "GET /api/device/equipment",
      "GET /api/device/pass-board",
      "GET /api/device/pass-monitor-board",
      "GET /api/device/station-screen",
      "GET /api/device/station-watch-board",
      "GET /api/device/stations",
      "PUT /api/device/battery",
    ],
  },
  {
    proof: "session device (source)",
    actions: [],
    basis:
      "Session reads/authorizer lists and previews whose writes are always undone; not ordering, payment, printing or drawer actions. Handler source, not universal request-device qualification.",
    routes: [
      "GET /api/adjustment-approvers",
      "GET /api/adjustment-reasons",
      "GET /api/bills",
      "GET /api/bills/:workingOrderId",
      "GET /api/bookings/:id",
      "GET /api/bookings/:id/also-booked",
      "GET /api/default-service-zone/offers",
      "GET /api/refund-drawers",
      "GET /api/expo/board",
      "GET /api/find-bill/options",
      "GET /api/invoice-corrections",
      "GET /api/invoice-corrections/:id",
      "GET /api/invoice-delivery-options",
      "GET /api/invoices/lookup",
      "GET /api/last-orders",
      "GET /api/menu-state",
      "GET /api/orders/counter-waiting",
      "GET /api/parties/:id/bills",
      "GET /api/parties/:id/bills/:billId/draft-preview",
      "GET /api/parties/:id/current-orders",
      "GET /api/parties/:id/drafts",
      "GET /api/parties/:id/groups",
      "GET /api/parties/:id/split-sources",
      "GET /api/sales/:id",
      "GET /api/sales/:id/deliveries",
      "GET /api/sales/:id/receipt",
      "GET /api/schedule/absences",
      "GET /api/schedule/shifts",
      "GET /api/schedule/swaps",
      "GET /api/service-zones/:zoneId/offers",
      "GET /api/stations",
      "GET /api/stations/:id/queue",
      "GET /api/stations/:stationId/today",
      "GET /api/tables/state",
      "GET /api/tender-refunds/:refundId",
      "GET /api/tender-refunds/:refundId/receipt",
      "GET /api/transactions",
      "GET /api/transactions/:saleId/receipt",
      "GET /api/transactions/:saleId/deliveries",
      "GET /api/transactions/:saleId/receipt-print",
      "GET /api/transactions/:saleId/refundable-tenders",
      "GET /api/transactions/:saleId/give-back",
      "GET /api/transactions/:saleId/customer-change",
      "GET /api/working-orders",
      "GET /api/working-orders/:id",
      "GET /api/working-orders/:id/lines",
      "GET /api/working-orders/:id/payments",
      "GET /api/working-orders/:id/placed",
      "GET /api/working-orders/:id/deferred-closure",
      "GET /api/zones",
      "GET /api/device/zones",
      "POST /api/sale-preview",
      "POST /api/parties/:id/bills/:billId/draft-preview",
      "POST /api/working-orders/:id/adjustments/preview",
      "POST /api/working-orders/:id/payments/preview",
    ],
  },
  {
    proof: "matching request (source)",
    actions: [],
    basis:
      "A passive count for boards offered by the device profile. Matching proof is tested in till-api.expo-board.test.ts.",
    routes: ["GET /api/kitchen/entry-counts"],
  },
  {
    proof: "matching request (source)",
    actions: [],
    basis:
      'Close ends a correction without filing; it moves no money, prints nothing and opens no drawer. invoice-correction-api.ts; zones and admission: invoice-correction-api.test.ts "refuses a till outside the invoice\'s zone, writing nothing, and files and closes once the zone is its own"',
    routes: ["POST /api/invoice-corrections/:id/close"],
  },
  {
    proof: "matching request (source)",
    actions: [],
    basis:
      "Show QR code gives a guest what the table's printed code gives; it orders nothing, takes no payment, prints nothing and opens no drawer. The device-proof sweep below covers absent and foreign proof; other refusals: till-bill-link.test.ts",
    routes: ["POST /api/parties/:id/bills/:billId/link"],
  },
  {
    proof: "matching request (source)",
    actions: [],
    basis:
      'Keep as tip moves money the bill already received from its applied amount to its tip, so it takes no payment, hands none out and opens no drawer. When that leaves the bill paid it issues the bill\'s invoice through issueIfFullyPaid, as a completing payment does. print-receipt never refuses: issuing queues no receipt (enqueueSaleReceipt, receipt-print.ts, only reserves a full invoice staged for email or A4 and can print a prepaid order\'s collection number), and the receipt is its own request, POST /api/sales/:id/receipt, which requires print-receipt; bill-overpaid.test.ts "keeping the excess as a tip queues no receipt, whether or not the till may print receipts"; refusals: bill-overpaid.test.ts "keep as tip is refused when tips are off"',
    routes: ["POST /api/working-orders/:id/overpaid/keep-as-tip"],
  },
  {
    proof: "matching request (source)",
    actions: [],
    basis:
      "Tip uses money already received. The last payment can issue the chosen document without opening the drawer (bill-tip-use.test.ts).",
    routes: ["POST /api/working-orders/:id/use-tip"],
  },
  {
    proof: "matching request (source)",
    actions: [],
    basis:
      "transaction-receipt-api.test.ts: orderless handover records completion without printing; request proof is checked before its transaction.",
    routes: ["POST /api/transactions/:saleId/receipt-print/handover"],
  },
  {
    proof: "matching request (tested)",
    actions: [],
    basis:
      "Request proof: till-api.request-device.test.ts. Receipt handover and clearing record completion; neither orders food, takes payment nor opens the drawer.",
    routes: ["POST /api/sales/:id/receipt/handover", "POST /api/tables/:id/cleared"],
  },
  {
    proof: "matching request (tested)",
    actions: [],
    basis:
      "Request proof: till-api.request-device.test.ts. Closing or reopening a station requires venue.configure or a permitted PIN, not an ordering or preparation action.",
    routes: ["PUT /api/stations/:stationId/today"],
  },
  {
    proof: "matching request (tested)",
    actions: [],
    basis:
      "Request proof: till-api.request-device.test.ts. Choosing display zones or approved profiles does not use that equipment to print, pay or open the drawer.",
    routes: ["PUT /api/device/zones", "POST /api/device/active-profile"],
  },
  {
    proof: "matching request (tested)",
    actions: [],
    basis:
      "Request proof: till-api.request-device.test.ts. Confirming the box time uses profile admission and the clock-specific staff/admin rules; it is not a selling action.",
    routes: ["POST /api/box-clock/challenge", "POST /api/box-clock/confirm"],
  },
  {
    proof: "matching request (tested)",
    actions: [],
    basis:
      "Request proof: till-api.request-device.test.ts. Staff manage their own schedule requests through their session; no selling action applies.",
    routes: [
      "POST /api/schedule/absences",
      "POST /api/schedule/swaps",
      "POST /api/schedule/swaps/:swapId/accept",
    ],
  },
  {
    proof: "matching request (tested)",
    actions: [],
    basis:
      "Personal settings, visit activity and till use require the session's device. The device-proof sweep below covers absent and foreign proof.",
    routes: [
      "PUT /api/session/locale",
      "POST /api/session/visit/activity",
      "POST /api/session/till-use",
      "PUT /api/session/phone",
      "PUT /api/session/pin",
    ],
  },
  {
    proof: "matching request (tested)",
    actions: [],
    basis: "The manager's staff permissions govern this action on the session's matching device.",
    routes: ["GET /api/session/manager-pin", "PUT /api/session/manager-pin"],
  },
  {
    proof: "matching request (tested)",
    actions: [],
    basis:
      "Request proof: till-api.session-resume.test.ts. A reloaded page reads its own sign-in and the profile's admission; no selling action applies.",
    routes: ["GET /api/session"],
  },
  {
    proof: "matching request (tested)",
    actions: [],
    basis:
      "Request proof: problem-report-api.test.ts. Any signed-in staff member can report a problem.",
    routes: [
      "POST /api/problem-reports",
      "GET /api/problem-reports/preview",
      "POST /api/problem-reports/:id/send",
    ],
  },
];

function routeKey(method: string, path: string): string {
  return `${method} ${path
    .replaceAll(id, ":param")
    .replace(/:[^/]+/g, ":param")
    .replace(/\/lines\/1(?=\/|$)/g, "/lines/:param")}`;
}

it("classifies every mounted till, device and schedule route and checks its declared device proof", async () => {
  const inventory = new Hono();
  mountTillApi(
    inventory,
    {
      admission: testTradingAdmission(),
      db: suite.db,
      backend: v.backend,
      clock: v.clock,
      cfg: v.cfg,
      secureCookies: false,
      venueLocale: v.cfg.locale,
      cardProvider: new SimulatorPaymentProvider(suite.db),
      workforceEnabled: true,
      liveEvents: new LiveEvents(),
      boxClock: {
        correction: {
          inTurn: async (fn) => fn(),
          set: async () => {
            throw new Error("unused clock setter");
          },
          steps: () => 0,
        },
        startUp: clockStartUp({ primaryAtStart: true }),
        steady: () => 0,
        requestFromBox: () => false,
      },
    },
    noopLog,
  );
  mountDeviceApi(
    inventory,
    {
      db: suite.db,
      cfg: v.cfg,
      secureCookies: false,
      pairingMode: createPairingMode(),
      devMode: true,
    },
    noopLog,
  );
  mountScheduleApi(inventory, { db: suite.db }, noopLog);
  mountDeviceLiveApi(
    inventory,
    { db: suite.db, bus: new LiveEvents(), resourceTypes: ["printers"] },
    noopLog,
  );
  mountProblemReportApi(
    inventory,
    {
      db: suite.db,
      saved: createProblemReportStore(
        reportDir,
        () => true,
        () => new Date(),
      ),
    },
    noopLog,
  );
  const mounted = new Set(
    inventory.routes
      .filter(({ method, path }) => method !== "ALL" && path.startsWith("/api/"))
      .map(({ method, path }) => routeKey(method, path)),
  );
  const rows = [
    ...ROUTES.map(([method, path, action]) => ({
      key: routeKey(method, path),
      actions: [action],
      proof: path.startsWith("/api/device/")
        ? "device cookie (source)"
        : "matching request (source)",
      basis:
        "Own ROUTES action refusal; inventory walk checks absent proof and, for matching requests, foreign proof",
    })),
    ...[...EXTERNAL_ACTION_ROUTES, ...ACTIONLESS_ROUTES].flatMap(({ routes, ...entry }) =>
      routes.map((route) => {
        const space = route.indexOf(" ");
        return { ...entry, key: routeKey(route.slice(0, space), route.slice(space + 1)) };
      }),
    ),
  ];
  for (const row of rows) {
    expect(
      new Set(rows.filter(({ key }) => key === row.key).map(({ proof }) => proof)).size,
      row.key,
    ).toBe(1);
  }
  const classified = new Set(rows.map(({ key }) => key));
  expect([...mounted].sort()).toEqual([...classified].sort());

  const full = await signIn([...CAPABILITY_FLAGS]);
  const other = await signIn([...CAPABILITY_FLAGS]);
  const sessionCookie = full.cookie.split(";")[0]!;
  const foreignDeviceCookie = other.cookie
    .split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${DEVICE_COOKIE}=`))!;
  const checked = new Set<string>();
  for (const { method, path } of inventory.routes) {
    const key = routeKey(method, path);
    if (checked.has(key)) continue;
    checked.add(key);
    const row = rows.find((entry) => entry.key === key);
    if (row === undefined) continue;
    const matchesSession = row.proof.startsWith("matching request");
    if (!matchesSession && row.proof !== "device cookie (source)") continue;
    for (const proof of matchesSession ? ["absent", "foreign"] : ["absent"]) {
      const controller = new AbortController();
      const response = await inventory.request(
        path.replace(/:([^/]+)/g, (_, name: string) => (name === "lineNo" ? "1" : id)),
        {
          method,
          headers: {
            "content-type": "application/json",
            cookie: proof === "absent" ? sessionCookie : `${sessionCookie}; ${foreignDeviceCookie}`,
          },
          ...(method === "GET"
            ? {}
            : {
                body:
                  key === "POST /api/session" || key === "POST /api/session/visit"
                    ? JSON.stringify({ personId: id, pin: "1234" })
                    : "{}",
              }),
          signal: controller.signal,
        },
      );
      try {
        expect([401, 403], `${key}: ${proof} device proof`).toContain(response.status);
        expect(await response.json(), `${key}: ${proof} device proof`).toEqual({
          error: { code: "device.unauthorized", params: {} },
        });
      } finally {
        controller.abort();
        if (!response.bodyUsed) await response.body?.cancel();
      }
    }
  }
});

it("lets a till without a reader check a refund up to the bill lookup", async () => {
  const cookie = sessions.get("integrated-card-payment")!;
  const answer = await send(cookie, "POST", `/api/working-orders/${id}/refunds/${id}/check`, {});
  expect(answer.body.error).toMatchObject({ code: "working_order.not_found" });
});

it.each([
  ["receipt", "print-receipt"],
  ["payment_slip", "print-receipt"],
  ["invoice", "print-receipt"],
  ["cash_drawer", "open-cash-drawer"],
  ["card_terminal", "integrated-card-payment"],
] as const)(
  "choosing equipment or returning to the profile default for %s needs %s",
  async (role, action) => {
    const { cookie } = await signIn(allBut(action));
    for (const selection of [{ id }, "default"]) {
      const answer = await send(cookie, "PUT", "/api/device/equipment", {
        role,
        selection,
        via: "list",
      });
      expect({ status: answer.status, error: answer.body.error }).toEqual(forbidden(action));
    }
  },
);

describe("each till route checks the profile action it needs", () => {
  for (const [method, path, lacking, expected, body] of ROUTES) {
    it(`refuses ${method} ${path.replaceAll(id, ":id")} without ${lacking}`, async () => {
      const cookie = path.startsWith("/api/device/")
        ? displayCookies.get(lacking)!
        : sessions.get(lacking)!;
      const answer = await send(cookie, method, path, body);
      expect({ status: answer.status, error: answer.body.error }).toEqual(expected);
    });
  }
});

describe("emailing a document needs a till that prints receipts or takes payments or orders", () => {
  const emailing = [
    "print-receipt",
    "take-orders",
    "take-cash",
    "integrated-card-payment",
    "hand-keyed-card-payment",
  ] as const;
  const email = { medium: "email", recipient: "ana@example.com", requestKey: randomUUID() };
  const again = { requestKey: randomUUID() };
  const EMAIL_ROUTES = [
    [`/api/sales/${id}/deliveries`, email, "invoice_delivery", "working_order.not_found"],
    [
      `/api/sales/${id}/deliveries/${id}/retry`,
      again,
      "invoice_delivery_retry",
      "working_order.not_found",
    ],
    [`/api/transactions/${id}/deliveries`, email, "invoice_delivery", "sale.not_found"],
    [
      `/api/transactions/${id}/deliveries/${id}/retry`,
      again,
      "invoice_delivery_retry",
      "sale.not_found",
    ],
  ] as const;

  it.each(EMAIL_ROUTES)(
    "refuses %s, an email, on a till that neither prints receipts nor takes payments or orders",
    async (path, body, action) => {
      const others = CAPABILITY_FLAGS.filter((flag) => !emailing.some((one) => one === flag));
      const answer = await send((await signIn(others)).cookie, "POST", path, body);
      expect({ status: answer.status, error: answer.body.error }).toEqual(forbidden(action));
    },
  );

  it.each(
    EMAIL_ROUTES.flatMap(([path, body, , missing]) =>
      emailing.map((action) => [path, action, body, missing] as const),
    ),
  )(
    "passes %s, an email, on a till with only %s, to the route's own checks",
    async (path, action, body, missing) => {
      const answer = await send((await signIn([action])).cookie, "POST", path, body);
      expect(answer.body.error?.code).toBe(missing);
    },
  );
});

it.each([
  ["POST", `/api/sales/${id}/payment-slip/${id}`],
  ["POST", `/api/working-orders/${id}/payments/${id}/slip-copy`],
  ["GET", `/api/sales/${id}/payment-slip-copy/${id}`],
  ["POST", `/api/sales/${id}/payment-slip-copy/${id}`],
])("no slip copy route exists: %s %s answers 404", async (method, path) => {
  // A session lacking print-receipt: a mounted copy route would refuse it 403 first.
  const answer = await app.request(path, {
    method,
    headers: { cookie: sessions.get("print-receipt")!, "content-type": "application/json" },
    ...(method === "POST" ? { body: "{}" } : {}),
  });
  expect({ status: answer.status, body: await answer.text() }).toEqual({
    status: 404,
    body: "404 Not Found",
  });
});

describe("A803 split: the panel's read", () => {
  it("is served to a session whose profile lacks take-orders", async () => {
    const answer = await send(
      sessions.get("take-orders")!,
      "GET",
      `/api/parties/${id}/split-sources`,
    );
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({ partyRevision: 0, bills: [] });
  });
});

describe("A803 split: the route", () => {
  it("refuses a loose selection without take-orders", async () => {
    const answer = await send(
      sessions.get("take-orders")!,
      "POST",
      `/api/parties/${id}/split-table`,
      {
        tableId: id,
        selection: { wholeBillIds: [], loose: [{ billId: id, lineIds: [id] }] },
        expectedPartyRevision: 0,
        expectedEdits: [],
      },
    );
    expect({ status: answer.status, error: answer.body.error }).toEqual(forbidden("take-orders"));
  });
});

describe("screens and actions are separate", () => {
  it("lets a visible, read-only live-orders profile look at the station and the pass, and refuses it preparing, handing over and payment", async () => {
    const { cookie } = await signIn(["show-station", "show-expo", "take-orders"]);
    expect((await send(cookie, "GET", `/api/stations/${stationId}/queue`)).status).toBe(200);
    expect((await send(cookie, "GET", "/api/expo/board")).status).toBe(200);
    const advance = await send(cookie, "POST", `/api/ticket-items/${id}/advance`, {
      to: "ready",
    });
    expect(advance.body.error).toEqual(forbidden("prepare-orders").error);
    const collect = await send(cookie, "POST", `/api/orders/${id}/collect`, {});
    expect(collect.body.error).toEqual(forbidden("hand-over-orders").error);
    const pay = await send(
      cookie,
      "POST",
      `/api/working-orders/${id}/payments`,
      billPayment("cash"),
    );
    expect(pay.body.error?.code).toBe("device.cash_not_allowed");
  });

  it("refuses a direct request to an action whose screen is hidden, and serves a permitted neighbouring one", async () => {
    // No `show-station`, no `prepare-orders`: the till offers no station screen, and the route
    // behind it still refuses.
    const { cookie } = await signIn(["take-orders"]);
    const advance = await send(cookie, "POST", `/api/ticket-items/${id}/advance`, {
      to: "ready",
    });
    expect({ status: advance.status, error: advance.body.error }).toEqual(
      forbidden("prepare-orders"),
    );
    const park = await send(cookie, "POST", "/api/working-orders", {
      dining: "eat_in",
      id: randomUUID(),
      lines: [{ menuItemId: v.counterItem("Draught beer"), quantity: "1" }],
    });
    expect(park.status).toBe(200);
  });

  it("lets a profile prepare without showing the station screen: a screen is not the permission", async () => {
    const { cookie } = await signIn(["prepare-orders"]);
    const advance = await send(cookie, "POST", `/api/ticket-items/${id}/advance`, {
      to: "preparing",
      stationId,
    });
    expect(advance.status).toBe(404);
    expect(advance.body.error?.code).toBe("ticket_item.not_found");
  });
});

describe("the order of a sale's refusals", () => {
  it("refuses a profile that takes no orders for that, before checking the zone it names", async () => {
    const deli = await withTransaction(suite.db, async (tx) => {
      const department = await createDepartment(tx, {
        name: `Deli ${randomUUID()}`,
      });
      return createServiceZone(tx, {
        name: `Deli ${randomUUID()}`,
        departmentId: department.id,
        orderStart: "counter",
      });
    });
    const restaurantOnly = await profile(allBut("take-orders"));
    await withTransaction(suite.db, async (tx) => {
      const [policy] = await tx
        .select({ departmentId: floorZones.departmentId })
        .from(floorZones)
        .where(eq(floorZones.id, v.counter.zoneId));
      await setProfileServiceAccess(tx, restaurantOnly, {
        departmentId: policy!.departmentId,
        allowedZoneIds: null,
        startingZoneId: v.counter.zoneId,
      });
    });
    const { cookie } = await signInOn(restaurantOnly);
    const sale = await send(cookie, "POST", `/api/working-orders/${id}/payments`, {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "3.00",
      dining: "eat_in",
      basket: {
        lines: [{ menuItemId: v.counterItem("Draught beer"), quantity: "1" }],
        zoneId: deli.id,
      },
    });
    expect({ status: sale.status, error: sale.body.error }).toEqual(forbidden("take-orders"));
  });
});

describe("the person's permission and the profile's action are both needed", () => {
  it("takes a presented bill's cash payment on a till without take-orders", async () => {
    const billId = await counterOrder(v, "Draught beer");
    await placeByHand(v, billId);
    const paid = await send(
      sessions.get("take-orders")!,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        ...billPayment("cash"),
        amount: "3.00",
        tendered: "3.00",
        applied: "3.00",
      },
    );
    expect(paid).toMatchObject({ status: 200, body: { balance: { status: "settled" } } });
  });

  /** Pay for the bill's first dish in cash, at 3.00, on a till without take-orders (by default, the
   * one lacking only take-orders). */
  async function payFirstDishWithoutTakeOrders(
    billId: string,
    path = "item-payments",
    invoice?: unknown,
    cookie = sessions.get("take-orders")!,
    on = app,
  ) {
    const [line] = await suite.db
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(workingOrderLines.lineNo)
      .limit(1);
    const picks = [{ lineId: line!.id }];
    const expectedEdits = [await withTransaction(suite.db, (tx) => readBillEditState(tx, billId))];
    const [bill] = await suite.db
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    const party =
      bill!.partyId === null
        ? {}
        : { partyId: bill!.partyId, expectedPartyRevision: await revisionOf(v, bill!.partyId) };
    return send(
      cookie,
      "POST",
      `/api/working-orders/${billId}/${path}`,
      path === "item-payments"
        ? {
            submissionId: randomUUID(),
            picks,
            ...party,
            expectedEdits,
            method: "cash",
            tendered: "3.00",
            applied: "3.00",
            tip: "0.00",
            ...(invoice === undefined ? {} : { invoice }),
          }
        : {
            picks,
            method: "cash",
            tendered: "3.00",
            ...(invoice === undefined ? {} : { invoice }),
          },
      on,
    );
  }

  /** The bills and invoices on file, which a reopen would add to. */
  const filed = () =>
    suite.db.all(sql`select (select count(*) from working_orders) as bills,
      (select count(*) from sales) as sales`)[0];

  const reopeningsOf = (billId: string) =>
    suite.db
      .all<{ how: string | null }>(
        sql`select closed_how as how from bill_reopenings where working_order_id = ${billId}
          order by reopened_at, rowid`,
      )
      .map((row) => row.how);

  async function statusOfBill(billId: string) {
    const [bill] = await suite.db
      .select({ status: workingOrders.status })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    return bill!.status;
  }

  /** A table's bill of a Draught beer and a Flan, served, its ticket printed and unpaid: Reopen bill
   * takes it. */
  async function printedTableBill(): Promise<string> {
    const { tabId } = await seat(v, await v.table(`Printed ${randomUUID().slice(0, 8)}`));
    await order(v, tabId, "Draught beer", "Flan");
    await withTransaction(suite.db, async (tx) => {
      await serveLine(tx, v.cfg, tabId, 1);
      await serveLine(tx, v.cfg, tabId, 2);
    });
    await printOrderForTest(
      { admission: testTradingAdmission(), db: suite.db, backend: v.backend, clock: v.clock },
      v.cfg,
      tabId,
      OPERATOR,
    );
    return tabId;
  }

  it("pays for items on a printed bill on a till without take-orders, reopening it", async () => {
    const billId = await printedTableBill();
    const before = filed() as { bills: number; sales: number };

    const paid = await payFirstDishWithoutTakeOrders(billId);

    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    expect(await statusOfBill(billId)).toBe("placed");
    expect(reopeningsOf(billId)).toEqual(["split"]);
    // The first receipt's substitution and the item's receipt.
    expect((filed() as { sales: number }).sales).toBe(before.sales + 2);
  });

  it("pays for a served dish of today's printed bill on a till without take-orders, its unserved dishes left on the reopened bill", async () => {
    const billId = await unservedBill();
    const before = reopenWrites();

    const paid = await payFirstDishWithoutTakeOrders(billId);

    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    expect(await statusOfBill(billId)).toBe("placed");
    expect(reopeningsOf(billId)).toEqual(["split"]);
    expect(reopenWrites()).toMatchObject({
      sales: before.sales + 2,
      stops: before.stops,
      voids: before.voids,
    });
  });

  it("previews it the same way, writing nothing", async () => {
    const billId = await printedTableBill();
    const before = filed();

    const previewed = await payFirstDishWithoutTakeOrders(billId, "item-payments/preview");

    expect(previewed.status, JSON.stringify(previewed.body)).toBe(200);
    expect(await statusOfBill(billId)).toBe("placed");
    expect(filed()).toEqual(before);
  });

  it("refuses Pay for items' preview on a printed bill on a till that neither takes orders nor takes payment", async () => {
    const { cookie } = await signIn(["print-receipt"]);
    const billId = await printedTableBill();
    const before = filed();

    const previewed = await payFirstDishWithoutTakeOrders(
      billId,
      "item-payments/preview",
      undefined,
      cookie,
    );

    expect({ status: previewed.status, error: previewed.body.error }).toEqual(
      forbidden("take-orders"),
    );
    expect(await statusOfBill(billId)).toBe("placed");
    expect(filed()).toEqual(before);
  });

  it.each(["take-cash", "integrated-card-payment", "hand-keyed-card-payment"] as const)(
    "reopens a printed bill on a till that takes payments but not orders: %s",
    async (action) => {
      const { cookie } = await signIn([action]);
      const billId = await printedTableBill();

      const reopened = await send(
        cookie,
        "POST",
        `/api/working-orders/${billId}/split-after-print`,
        {},
      );

      expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
      expect(reopened.body.correctiveNumber).toEqual(expect.any(String));
    },
  );

  /** What a reopen, and a reopen stopping dishes, would add to. */
  const reopenWrites = () =>
    suite.db.all(sql`select (select count(*) from working_orders) as bills,
      (select count(*) from sales) as sales,
      (select count(*) from line_service_cancellations) as stops,
      (select count(*) from kitchen_notices where kind = 'void') as voids`)[0] as Record<
      string,
      number
    >;

  /** The Draught beer served and the Flan not, printed anyway: a bill whose unserved dishes may be
   * stopped. */
  async function unservedBill(): Promise<string> {
    const { tabId } = await seat(v, await v.table(`Unserved ${randomUUID().slice(0, 8)}`));
    await order(v, tabId, "Draught beer", "Flan");
    await withTransaction(suite.db, (tx) => serveLine(tx, v.cfg, tabId, 1));
    await printOrderForTest(
      { admission: testTradingAdmission(), db: suite.db, backend: v.backend, clock: v.clock },
      v.cfg,
      tabId,
      OPERATOR,
    );
    return tabId;
  }

  async function withoutPaymentPermission() {
    const [admin] = await suite.db
      .select({ permissions: roles.permissions })
      .from(roles)
      .where(eq(roles.builtInKey, "admin"));
    const suffix = randomUUID();
    const [role] = await suite.db
      .insert(roles)
      .values({
        name: `Admin without payment.take ${suffix}`,
        nameFolded: `admin without payment.take ${suffix}`,
        permissions: admin!.permissions.filter((held) => held !== "payment.take"),
      })
      .returning({ id: roles.id, permissions: roles.permissions });
    const [someone] = await seedPersons(suite.db, {
      displayName: `Cannot collect ${randomUUID()}`,
      pinHash: hashPin("5555"),
    });
    await withTransaction(suite.db, async (tx) => {
      await tx.delete(personRoles).where(eq(personRoles.personId, someone!.id));
      await tx.insert(personRoles).values({ personId: someone!.id, roleId: role!.id });
    });
    const { cookie } = await signIn(["take-cash"], "admin", someone!.id);
    return { cookie, role };
  }

  it("lets a payment-only device preview and answer only for a bill it would send in its zones", async () => {
    const { partyId, tabId, revision } = await seat(v, await v.table(randomUUID().slice(0, 8)));
    await withTransaction(suite.db, async (tx) => {
      const round = await priceTabRound(tx, v.cfg, tabId, [
        { menuItemId: v.item("Draught beer"), quantity: "1" },
      ]);
      await insertTabRound(tx, v.cfg, round, round.rows);
    });
    const url = `/api/parties/${partyId}/allergy`;
    const neither = await signIn(["print-receipt"]);
    const noRight = await withoutPaymentPermission();
    const submissionId = randomUUID();
    const payer = await signIn(["take-cash"]);
    const restricted = await profile(["take-cash"]);
    await setProfileServiceAccess(suite.db, restricted, {
      departmentId: await departmentOf(v, v.counter.zoneId),
      allowedZoneIds: [v.counter.zoneId],
      startingZoneId: v.counter.zoneId,
    });
    const outside = await signInOn(restricted);
    const zone = eq(floorZones.id, v.tables.zoneId);
    const ask = (cookie: string, method: string, orderId = tabId) =>
      method === "POST"
        ? send(cookie, method, url + "/send-preview", { kind: "lines", orderId, lineNos: [] })
        : send(cookie, method, url, {
            paymentOrderId: orderId,
            submissionId,
            expectedPartyRevision: revision,
            allergy: { party: { answer: "none", guests: [] }, ticks: [] },
          });
    for (const method of ["POST", "PUT"])
      expect((await ask(payer.cookie, method)).body.error?.code).toBe("device.forbidden_action");
    await suite.db.update(floorZones).set({ tablePayFirst: true }).where(zone);
    try {
      expect((await send(payer.cookie, "GET", url)).body.error?.code).toBe(
        "device.forbidden_action",
      );
      for (const method of ["POST", "PUT"]) {
        expect((await ask(neither.cookie, method)).body.error?.code).toBe(
          "device.forbidden_action",
        );
        expect((await ask(payer.cookie, method, randomUUID())).body.error?.code).toBe(
          "device.forbidden_action",
        );
        expect((await ask(outside.cookie, method)).body.error?.code).toBe(
          "service_zone.not_allowed",
        );
        expect((await ask(noRight.cookie, method)).body.error).toMatchObject({
          code: "authorization.not_permitted",
          params: { permission: "payment.take" },
        });
        const allowed = await ask(payer.cookie, method);
        expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
        if (method === "PUT") expect(await ask(payer.cookie, method)).toEqual(allowed);
      }
    } finally {
      await suite.db.update(floorZones).set({ tablePayFirst: false }).where(zone);
    }
  });

  it("refuses guest Pay without a payment action or permission", async () => {
    const pay = async (cookie: string) => {
      const result = await send(cookie, "POST", `/api/tables/${id}/guest-job/pay`, {
        submissionId: id,
      });
      return { status: result.status, error: result.body.error };
    };
    expect(await pay((await signIn(["take-orders"])).cookie)).toEqual(forbidden("pay"));
    expect(await pay((await withoutPaymentPermission()).cookie)).toEqual({
      status: 403,
      error: { code: "authorization.not_permitted", params: { permission: "payment.take" } },
    });
  });

  it("asks the person for Take payments before reopening a printed bill on a till that takes payments but not orders", async () => {
    const { cookie, role } = await withoutPaymentPermission();
    const billId = await printedTableBill();
    const before = reopenWrites();
    const reopen = () =>
      send(cookie, "POST", `/api/working-orders/${billId}/split-after-print`, {});

    const refused = await reopen();

    expect({ status: refused.status, error: refused.body.error }).toEqual({
      status: 403,
      error: { code: "authorization.not_permitted", params: { permission: "payment.take" } },
    });
    expect(await statusOfBill(billId)).toBe("placed");
    expect(reopenWrites()).toEqual(before);

    await suite.db
      .update(roles)
      .set({ permissions: [...role!.permissions, "payment.take"] })
      .where(eq(roles.id, role!.id));
    const reopened = await reopen();

    expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
    expect(await statusOfBill(billId)).toBe("abandoned");
  });

  it("tells a till without take-orders that it cannot stop a printed bill's unserved dishes", async () => {
    const billId = await unservedBill();
    const unserved = (answer: { status: number; body: Record<string, unknown> }) => {
      const error = answer.body.error as { code: string; params: { canStop: unknown } };
      return { status: answer.status, code: error.code, canStop: error.params.canStop };
    };
    const reopen = async (capabilities: readonly string[]) =>
      unserved(
        await send(
          (await signIn(capabilities)).cookie,
          "POST",
          `/api/working-orders/${billId}/split-after-print`,
          {},
        ),
      );

    expect(await reopen(["take-cash"])).toEqual({
      status: 409,
      code: "bill.unserved_dishes",
      canStop: false,
    });
    expect(await reopen(CAPABILITY_FLAGS)).toEqual({
      status: 409,
      code: "bill.unserved_dishes",
      canStop: true,
    });
    expect(await statusOfBill(billId)).toBe("placed");
  });

  it("tells a till without take-orders that Pay for items cannot stop an earlier day's printed bill's unserved dishes", async () => {
    // Staff without `sale.rectify`, and no approver, credit an earlier day's printed bill whole,
    // which asks to stop its unserved dishes; a bill of today is reopened in place and keeps them.
    const billId = await unservedBill();
    const [receipt] = await suite.db
      .select({ issuedAt: sales.issuedAt })
      .from(sales)
      .where(eq(sales.workingOrderId, billId));
    const nextDay = tillApp(clockAt(Date.parse(receipt!.issuedAt) + 30 * 3600_000));
    const before = reopenWrites();
    const pay = async (capabilities: readonly string[]) => {
      const { cookie } = await signIn(capabilities, "staff");
      const paid = await payFirstDishWithoutTakeOrders(
        billId,
        "item-payments",
        undefined,
        cookie,
        nextDay,
      );
      const error = paid.body.error as { code: string; params: { canStop: unknown } };
      return { status: paid.status, code: error.code, canStop: error.params.canStop };
    };

    expect(await pay(allBut("take-orders"))).toEqual({
      status: 409,
      code: "bill.unserved_dishes",
      canStop: false,
    });
    expect(await pay(CAPABILITY_FLAGS)).toEqual({
      status: 409,
      code: "bill.unserved_dishes",
      canStop: true,
    });
    expect(await statusOfBill(billId)).toBe("placed");
    expect(reopenWrites()).toEqual(before);
  });

  it("refuses Stop these dishes and reopen on a till without take-orders, writing nothing", async () => {
    const { cookie } = await signIn(["take-cash"]);
    const billId = await unservedBill();
    const before = reopenWrites();

    const refused = await send(cookie, "POST", `/api/working-orders/${billId}/split-after-print`, {
      stopUnserved: true,
    });

    expect({ status: refused.status, error: refused.body.error }).toEqual(forbidden("take-orders"));
    expect(await statusOfBill(billId)).toBe("placed");
    expect(reopenWrites()).toEqual(before);

    const control = await unservedBill();
    const stopped = await send(
      (await signIn(CAPABILITY_FLAGS)).cookie,
      "POST",
      `/api/working-orders/${control}/split-after-print`,
      { stopUnserved: true },
    );
    expect(stopped.status, JSON.stringify(stopped.body)).toBe(200);
    // The kitchen is told to stop the fired Flan.
    expect(reopenWrites().voids).toBe(before.voids! + 1);
  });

  it("refuses Reopen bill on a till that neither takes orders nor takes payment, writing nothing", async () => {
    const { cookie } = await signIn(["print-receipt", "open-cash-drawer", "close-deferred"]);
    const billId = await printedTableBill();
    const before = reopenWrites();

    const refused = await send(
      cookie,
      "POST",
      `/api/working-orders/${billId}/split-after-print`,
      {},
    );

    expect({ status: refused.status, error: refused.body.error }).toEqual(forbidden("take-orders"));
    expect(await statusOfBill(billId)).toBe("placed");
    expect(reopenWrites()).toEqual(before);
  });

  /** Reopens the printed bill in place, as the till that just read it. */
  async function reopenInPlace(cookie: string, billId: string) {
    const [bill] = await suite.db
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    return send(cookie, "POST", `/api/working-orders/${billId}/reopen`, {
      expectedRevision: bill!.revision,
    });
  }

  it.each([
    "take-orders",
    "take-cash",
    "integrated-card-payment",
    "hand-keyed-card-payment",
  ] as const)(
    "reopens a closed bill in place on a till with any one of these actions: %s",
    async (action) => {
      const { cookie } = await signIn([action]);
      const billId = await printedTableBill();
      const before = reopenWrites();

      const reopened = await reopenInPlace(cookie, billId);

      expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
      expect(await statusOfBill(billId)).toBe("open");
      expect(reopenWrites()).toEqual(before);
    },
  );

  it("refuses reopening a closed bill in place on a till that neither takes orders nor takes payment, writing nothing", async () => {
    const { cookie } = await signIn(["print-receipt", "open-cash-drawer", "close-deferred"]);
    const billId = await printedTableBill();
    const before = reopenWrites();

    const refused = await reopenInPlace(cookie, billId);

    expect({ status: refused.status, error: refused.body.error }).toEqual(forbidden("take-orders"));
    expect(await statusOfBill(billId)).toBe("placed");
    expect(reopenWrites()).toEqual(before);
  });

  /** Closes the reopened bill as the till that just read it, `how` as the till asks. */
  async function closeReopened(
    cookie: string,
    billId: string,
    how: "unchanged" | "print" | "email",
  ) {
    const [bill] = await suite.db
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    return send(cookie, "POST", `/api/working-orders/${billId}/close-reopened`, {
      how,
      expectedRevision: bill!.revision,
    });
  }

  /** A printed table bill reopened in place on a till that may do everything, with a Draught beer added
   * since, so a close files. */
  async function changedReopenedBill(): Promise<string> {
    const billId = await printedTableBill();
    const reopened = await reopenInPlace((await signIn(CAPABILITY_FLAGS)).cookie, billId);
    expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
    await order(v, billId, "Draught beer");
    return billId;
  }

  it.each([
    "take-orders",
    "take-cash",
    "integrated-card-payment",
    "hand-keyed-card-payment",
  ] as const)(
    "closes a reopened bill with no changes on a till with any one of these actions: %s",
    async (action) => {
      const { cookie } = await signIn([action]);
      const billId = await printedTableBill();
      expect((await reopenInPlace(cookie, billId)).status).toBe(200);
      const before = reopenWrites();

      const closed = await closeReopened(cookie, billId, "unchanged");

      expect(closed.status, JSON.stringify(closed.body)).toBe(200);
      expect(await statusOfBill(billId)).toBe("placed");
      expect(reopenWrites()).toEqual(before);
    },
  );

  it("refuses closing a reopened bill on a till that neither takes orders nor takes payment, filing nothing", async () => {
    const { cookie } = await signIn(["print-receipt", "open-cash-drawer", "close-deferred"]);
    const billId = await changedReopenedBill();
    const before = reopenWrites();

    for (const how of ["print", "unchanged", "email"] as const) {
      const refused = await closeReopened(cookie, billId, how);
      expect({ status: refused.status, error: refused.body.error }, how).toEqual(
        forbidden("take-orders"),
      );
    }

    expect(await statusOfBill(billId)).toBe("open");
    expect(reopenWrites()).toEqual(before);
  });

  it("closes a changed bill with Print on a till without print-receipt, queueing no print job and listing the correction", async () => {
    const { cookie, deviceId } = await signIn(["take-cash"]);
    const { id: receiptPrinterId } = await receiptPrinter({ db: suite.db });
    await suite.db.update(devices).set({ receiptPrinterId }).where(eq(devices.id, deviceId));
    const billId = await changedReopenedBill();
    const jobs = () => suite.db.select().from(printJobs);
    const before = { jobs: await jobs(), sales: (await suite.db.select().from(sales)).length };

    const closed = await closeReopened(cookie, billId, "print");

    expect(closed.status, JSON.stringify(closed.body)).toBe(200);
    expect(await statusOfBill(billId)).toBe("placed");
    expect(await jobs()).toEqual(before.jobs);
    expect((await suite.db.select().from(sales)).length).toBe(before.sales + 1);
    const { correction } = closed.body as { correction?: { saleId: string; way: string } };
    expect(correction).toMatchObject({ way: "listed" });
    expect(await undeliveredSaleIds({ db: suite.db })).toContain(correction!.saleId);
  });

  it.each([
    "take-orders",
    "take-cash",
    "integrated-card-payment",
    "hand-keyed-card-payment",
  ] as const)(
    "passes Email on a reopened bill, on a till without print-receipt but with %s, to the route's own checks",
    async (action) => {
      const { cookie } = await signIn([action]);
      const billId = await changedReopenedBill();

      const answer = await closeReopened(cookie, billId, "email");

      expect(answer.body.error).toEqual({
        code: "management.request_invalid",
        params: { field: "recipient" },
      });
    },
  );

  it("refuses Reopen naming a table on a till without take-orders, filing nothing", async () => {
    const everything = (await signIn(CAPABILITY_FLAGS)).cookie;
    const billId = await printedTableBill();
    const [bill] = await suite.db
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    const left = await send(everything, "POST", `/api/parties/${bill!.partyId}/unpaid-departure`, {
      billId,
      expectedPartyRevision: await revisionOf(v, bill!.partyId!),
      expectedEdits: [await withTransaction(suite.db, (tx) => readBillEditState(tx, billId))],
      reason: "Left without paying",
    });
    expect(left.status, JSON.stringify(left.body)).toBe(200);
    const reopen = async (cookie: string) =>
      send(cookie, "POST", `/api/working-orders/${billId}/split-after-print`, {
        to: { tableId: await v.table(`Free ${randomUUID().slice(0, 8)}`) },
        otherPartyId: null,
        expectedEdits: [],
      });
    const before = reopenWrites();

    const refused = await reopen((await signIn(["take-cash"])).cookie);

    expect({ status: refused.status, error: refused.body.error }).toEqual(forbidden("take-orders"));
    expect(await statusOfBill(billId)).toBe("placed");
    expect(reopenWrites()).toEqual(before);

    const reopened = await reopen(everything);
    expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
    expect(await statusOfBill(billId)).toBe("abandoned");
  });

  it("refuses Reopen naming the counter on a till without take-orders, filing nothing", async () => {
    const everything = (await signIn(CAPABILITY_FLAGS)).cookie;
    const billId = await printedTableBill();
    const [bill] = await suite.db
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    const left = await send(everything, "POST", `/api/parties/${bill!.partyId}/unpaid-departure`, {
      billId,
      expectedPartyRevision: await revisionOf(v, bill!.partyId!),
      expectedEdits: [await withTransaction(suite.db, (tx) => readBillEditState(tx, billId))],
      reason: "Left without paying",
    });
    expect(left.status, JSON.stringify(left.body)).toBe(200);
    const reopen = (cookie: string) =>
      send(cookie, "POST", `/api/working-orders/${billId}/split-after-print`, {
        to: { counter: { zoneId: null } },
        expectedEdits: [],
      });
    const before = reopenWrites();

    const refused = await reopen((await signIn(["take-cash"])).cookie);

    expect({ status: refused.status, error: refused.body.error }).toEqual(forbidden("take-orders"));
    expect(await statusOfBill(billId)).toBe("placed");
    expect(reopenWrites()).toEqual(before);

    const reopened = await reopen(everything);
    expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
    expect(await statusOfBill(billId)).toBe("abandoned");
  });

  /** A table's bill printed as a full invoice and reopened by Reopen bill, on a till that may do
   * everything; the reopened bill. */
  async function reopenedFullInvoiceBill(): Promise<string> {
    const { cookie } = await signIn(CAPABILITY_FLAGS);
    const { tabId } = await seat(v, await v.table(`Full ${randomUUID().slice(0, 8)}`));
    await order(v, tabId, "Draught beer", "Flan");
    await withTransaction(suite.db, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      await serveLine(tx, v.cfg, tabId, 1);
      await serveLine(tx, v.cfg, tabId, 2);
    });
    const [bill] = await suite.db
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, tabId));
    const chosen = await send(cookie, "PUT", `/api/working-orders/${tabId}/invoice-choice`, {
      revision: bill!.revision,
      expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, tabId)),
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Harbour Foods",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    expect(chosen.status, JSON.stringify(chosen.body)).toBe(200);
    await printOrderForTest(
      { admission: testTradingAdmission(), db: suite.db, backend: v.backend, clock: v.clock },
      v.cfg,
      tabId,
      OPERATOR,
    );
    const reopened = await send(
      cookie,
      "POST",
      `/api/working-orders/${tabId}/split-after-print`,
      {},
    );
    expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
    return reopened.body.billId as string;
  }

  const anotherCustomer = {
    invoiceType: "F1",
    recipient: {
      taxId: "12345678Z",
      legalName: "Lighthouse Catering",
      address: "9 Quay Road, 28013 Madrid, Madrid",
      countryCode: "ES",
    },
  };

  it("refuses an invoice choice with Pay for items on a till without take-orders, even on a bill already reopened, writing nothing", async () => {
    const billId = await reopenedFullInvoiceBill();
    const before = filed();

    const previewed = await payFirstDishWithoutTakeOrders(
      billId,
      "item-payments/preview",
      anotherCustomer,
    );
    const paid = await payFirstDishWithoutTakeOrders(billId, "item-payments", anotherCustomer);

    expect({ status: previewed.status, error: previewed.body.error }).toEqual(
      forbidden("take-orders"),
    );
    expect({ status: paid.status, error: paid.body.error }).toEqual(forbidden("take-orders"));
    expect(await statusOfBill(billId)).toBe("open");
    expect(filed()).toEqual(before);
  });

  it("pays for items on an open bill on a till without take-orders", async () => {
    const billId = await counterOrder(v, "Draught beer", "Flan");

    const paid = await payFirstDishWithoutTakeOrders(billId);

    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    expect(await statusOfBill(billId)).toBe("open");
  });

  /** A Counter order of a Draught beer and a Flan sent with no receipt, in the counter zone made to take
   * payment after sending while the order opens; the zone's own setting is put back after. */
  async function sentCounterOrder(): Promise<string> {
    const zone = eq(floorZones.id, v.counter.zoneId);
    const [prior] = await suite.db
      .select({ paidWhen: floorZones.paidWhen })
      .from(floorZones)
      .where(zone);
    await withTransaction(suite.db, (tx) =>
      tx.update(floorZones).set({ paidWhen: "ticket_then_pay" }).where(zone),
    );
    try {
      const billId = await counterOrder(v, "Draught beer", "Flan");
      await placeOrder(
        { admission: testTradingAdmission(), db: suite.db, backend: v.backend, clock: v.clock },
        v.cfg,
        billId,
        OPERATOR,
      );
      return billId;
    } finally {
      await withTransaction(suite.db, (tx) =>
        tx.update(floorZones).set({ paidWhen: prior!.paidWhen }).where(zone),
      );
    }
  }

  it("pays for items on a sent Counter order on a till without take-orders", async () => {
    const billId = await sentCounterOrder();
    const before = filed() as { bills: number; sales: number };

    const paid = await payFirstDishWithoutTakeOrders(billId);

    expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    expect(await statusOfBill(billId)).toBe("placed");
    expect(filed()).toEqual({ bills: before.bills + 1, sales: before.sales + 1 });
  });

  it("previews items of a sent Counter order on a till without take-orders", async () => {
    const billId = await sentCounterOrder();

    const previewed = await payFirstDishWithoutTakeOrders(billId, "item-payments/preview");

    expect(previewed.status, JSON.stringify(previewed.body)).toBe(200);
    expect(previewed.body).toMatchObject({ total: "3.00" });
  });

  it("checks drawer assignment even without a staff role on a drawer-enabled profile", async () => {
    const personId = await person("staff");
    const { cookie } = await signIn(CAPABILITY_FLAGS, "staff");
    const memberships = await withTransaction(suite.db, (tx) =>
      tx.delete(personRoles).where(eq(personRoles.personId, personId)).returning(),
    );
    try {
      const open = await send(cookie, "POST", "/api/drawer/open", {});
      expect(open.status).toBe(400);
      expect(open.body.error?.code).toBe("drawer.no_printer");
    } finally {
      await withTransaction(suite.db, (tx) => tx.insert(personRoles).values(memberships));
    }
  });

  it("refuses an admin the drawer on a profile that does not open it", async () => {
    const { cookie } = await signIn(allBut("open-cash-drawer"), "admin");
    const open = await send(cookie, "POST", "/api/drawer/open", {});
    expect({ status: open.status, error: open.body.error }).toEqual(forbidden("drawer_open"));
  });

  it.each([[["take-orders"]], [["take-orders", "act-as-kds"]]])(
    "lets staff sign in and take an order with stored flags %j",
    async (capabilities) => {
      const { cookie } = await signIn(capabilities, "staff");
      const park = await send(cookie, "POST", "/api/working-orders", {
        dining: "eat_in",
        id: randomUUID(),
        lines: [{ menuItemId: v.counterItem("Draught beer"), quantity: "1" }],
      });
      expect(park.status).toBe(200);
    },
  );

  it("refuses the same staff member the same order on a profile that does not take orders", async () => {
    const { cookie } = await signIn(allBut("take-orders"), "staff");
    const park = await send(cookie, "POST", "/api/working-orders", {
      dining: "eat_in",
      id: randomUUID(),
      lines: [{ menuItemId: v.counterItem("Draught beer"), quantity: "1" }],
    });
    expect({ status: park.status, error: park.body.error }).toEqual(forbidden("take-orders"));
  });
});

describe("a shared kitchen display", () => {
  it("confines an admin session on a display to kitchen routes, even with ordering capabilities", async () => {
    const { cookie, deviceId } = await signIn(CAPABILITY_FLAGS);
    const kds = await profile(CAPABILITY_FLAGS, "kds");
    await suite.db.update(devices).set({ deviceProfileId: kds }).where(eq(devices.id, deviceId));
    const order = await counterOrder(v, "Draught beer");
    for (const [path, body] of [
      ["/api/working-orders", { dining: "eat_in", id: randomUUID(), lines: [] }],
      [`/api/working-orders/${order}/payments`, billPayment("cash")],
      [`/api/working-orders/${order}/payments`, billPayment("card", "reader")],
      ["/api/drawer/open", {}],
      ["/api/device/active-profile", { profileId: kds }],
    ] as const) {
      const answer = await send(cookie, "POST", path, body);
      expect.soft({ path, status: answer.status, code: answer.body.error?.code }).toEqual({
        path,
        status: 401,
        code: "session.required",
      });
    }
  });

  it("reaches no ordering, payment or drawer route on its own cookie, with nobody signed in", async () => {
    const cookie = await display(CAPABILITY_FLAGS);
    const order = await counterOrder(v, "Draught beer");
    for (const [path, body] of [
      ["/api/working-orders", { dining: "eat_in", id: randomUUID(), lines: [] }],
      [`/api/working-orders/${order}/payments`, cash],
      ["/api/drawer/open", {}],
    ] as const) {
      const answer = await send(cookie, "POST", path, body);
      expect({ path, status: answer.status, code: answer.body.error?.code }).toEqual({
        path,
        status: 401,
        code: "session.required",
      });
    }
  });

  it("refuses preparing from a display whose profile does not prepare, on both display routes", async () => {
    const cookie = await display(["take-orders", "hand-over-orders"]);
    for (const path of [
      `/api/device/ticket-items/${id}/advance`,
      `/api/device/kitchen-notices/${id}/acknowledge`,
    ]) {
      const answer = await send(cookie, "POST", path, { to: "ready" });
      expect({ path, status: answer.status, error: answer.body.error }).toEqual({
        path,
        ...forbidden("prepare-orders"),
      });
    }
  });

  for (const [path, lacking] of [
    [`/api/device/orders/${id}/ready`, "prepare-orders"],
    [`/api/device/parties/${id}/groups/${id}/ready`, "prepare-orders"],
    [`/api/device/working-orders/${id}/lines/move-station`, "take-orders"],
    ["/api/device/pass-screen/release", "prepare-orders"],
  ] as const) {
    it(`refuses the display's ${path.replaceAll(id, ":id")} without ${lacking}`, async () => {
      const cookie = await passDisplay(
        ["take-orders", "prepare-orders", "hand-over-orders"].filter((flag) => flag !== lacking),
      );
      const answer = await send(cookie, "POST", path, {
        submissionId: randomUUID(),
        expectedPartyRevision: 0,
      });
      expect({ status: answer.status, error: answer.body.error }).toEqual(forbidden(lacking));
    });
  }

  it("refuses the display's pass release with prepare-orders but without run-the-pass", async () => {
    const cookie = await passDisplay(["prepare-orders"]);
    const answer = await send(cookie, "POST", "/api/device/pass-screen/release", {
      submissionId: randomUUID(),
      target: { kind: "group", partyId: id, groupId: id },
      ticketItemIds: [id],
      expectedContext: "0".repeat(64),
    });
    expect({ status: answer.status, error: answer.body.error }).toEqual(forbidden("run-the-pass"));
  });

  it("lets a display that prepares reach the station's own refusal for an unknown item", async () => {
    const cookie = await display(["prepare-orders"]);
    const answer = await send(cookie, "POST", `/api/device/ticket-items/${id}/advance`, {
      to: "ready",
    });
    expect({ status: answer.status, code: answer.body.error?.code }).toEqual({
      status: 404,
      code: "ticket_item.not_found",
    });
  });
});

describe("the till's boot read", () => {
  it("names the active profile's starting screen, and none without a device", async () => {
    const [row] = await seedDeviceProfiles(suite.db, {
      name: `Pass ${randomUUID()}`,
      formFactor: "pos",
      capabilities: ["show-expo", "take-orders"],
      startingScreen: "show-expo",
    });
    const device = await enrolDeviceForTest(suite.db, v.cfg, {
      name: `Till ${randomUUID()}`,
      profileId: row!.id,
    });
    const boot = await send(
      `${DEVICE_COOKIE}=${device.deviceId}.${device.token}`,
      "GET",
      "/api/till",
    );
    expect(boot.body.startingScreen).toBe("show-expo");
    const cookieless = await app.request("/api/till");
    expect(await cookieless.json()).not.toHaveProperty("startingScreen");
  });
});

describe("a refund checks the action its payment was taken with", () => {
  let bill: string;
  const paid: Partial<Record<"cash" | "manual" | "reader", string>> = {};

  beforeAll(async () => {
    const { cookie } = await signIn(CAPABILITY_FLAGS);
    const { tabId } = await seat(v, await v.table(`R ${randomUUID()}`));
    bill = tabId;
    await order(v, bill, "Paella", "Paella", "Paella");
    const take = async (body: Record<string, unknown>) => {
      const answer = await send(cookie, "POST", `/api/working-orders/${bill}/payments`, {
        expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, bill)),
        kind: "contribution",
        amount: "1.00",
        submissionId: randomUUID(),
        applied: "1.00",
        tip: "0.00",
        ...body,
      });
      expect(answer.status).toBe(200);
      return (answer.body as { payment: { id: string } }).payment.id;
    };
    paid.cash = await take({ method: "cash", tendered: "1.00" });
    paid.manual = await take({ method: "card", entry: "manual" });
    paid.reader = await take({ method: "card", entry: "reader", simulationOutcome: "captured" });
  }, 120_000);

  for (const [kind, lacking, expected] of [
    ["cash", "take-cash", { status: 403, error: { code: "device.cash_not_allowed", params: {} } }],
    ["manual", "hand-keyed-card-payment", forbidden("hand-keyed-card-payment")],
    ["reader", "integrated-card-payment", forbidden("pay")],
  ] as const) {
    it(`refuses POST /api/working-orders/:id/payments/:paymentId/refunds of a ${kind} payment without ${lacking}`, async () => {
      const { cookie } = await signIn(allBut(lacking));
      const answer = await send(
        cookie,
        "POST",
        `/api/working-orders/${bill}/payments/${paid[kind]}/refunds`,
        {},
      );
      expect({ status: answer.status, error: answer.body.error }).toEqual(expected);
    });

    it(`reaches the refund's own checks for a ${kind} payment on a profile with ${lacking}`, async () => {
      const { cookie } = await signIn(CAPABILITY_FLAGS);
      const answer = await send(
        cookie,
        "POST",
        `/api/working-orders/${bill}/payments/${paid[kind]}/refunds`,
        {},
      );
      expect(answer.body.error?.code).toBe("management.request_invalid");
    });
  }

  it("uses the device's cash capability when returning a reader payment in cash", async () => {
    const path = `/api/working-orders/${bill}/payments/${paid.reader}/refunds`;
    const body = {
      submissionId: randomUUID(),
      appliedAmount: "1.00",
      tipAmount: "0.00",
      reason: "Guest asked for cash",
      cashInstead: true,
    };
    const withoutCash = await signIn(allBut("take-cash"));
    const refused = await send(withoutCash.cookie, "POST", path, body);
    expect(refused.body.error?.code).toBe("device.cash_not_allowed");
    const withoutReader = await signIn(allBut("integrated-card-payment"), "staff");
    const needsPin = await send(withoutReader.cookie, "POST", path, body);
    expect(needsPin.body.error).toEqual({
      code: "authorization.not_permitted",
      params: { permission: "sale.refund" },
    });
  });
});

it("lets admitted staff save display zones while their profile still refuses ordering", async () => {
  const { cookie } = await signIn([], "staff");
  const current = await send(cookie, "GET", "/api/device/zones");
  expect(current.status).toBe(200);
  expect(current.body.startingZoneId).toEqual(expect.any(String));
  expect((await send(cookie, "PUT", "/api/device/zones", current.body)).status).toBe(200);
  const order = await send(cookie, "POST", "/api/working-orders", {
    dining: "eat_in",
    id: randomUUID(),
    lines: [],
  });
  expect({ status: order.status, error: order.body.error }).toEqual(forbidden("take-orders"));
});

it("requires Runs the pass on both signed-in Ready routes", async () => {
  const { cookie } = await signIn(allBut("run-the-pass"));
  for (const path of [`/api/orders/${id}/ready`, `/api/parties/${id}/groups/${id}/ready`]) {
    const answer = await send(cookie, "POST", path, {});
    expect({ status: answer.status, error: answer.body.error }).toEqual(forbidden("run-the-pass"));
  }
});
