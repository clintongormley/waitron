import { mountRequestId } from "./request-id.js";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { fixturePasswordHash, fixturePinHash } from "./testing/known-secret-hashes.js";
import { seedDeviceProfiles, seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { and, eq, ne, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  deviceProfiles,
  devices,
  invoiceDeliveries,
  outgoingMail,
  readMail,
  invoiceSeries,
  printAgents,
  printJobs,
  receiptReprints,
  printers,
  taxpayer,
  withTransaction,
} from "@waitron/db";
import {
  assignMenuToVenue,
  createMenu,
  createCategory,
  createProduct,
  listAvailableProducts,
} from "@waitron/menu";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";

import {
  MAX_DELIVERY_ATTEMPTS,
  columnsFor,
  createPrinter,
  enqueuePrintJob,
} from "@waitron/printing";
import type { PrintSendFailureCode } from "@waitron/print-agent";
import { recordSale } from "@waitron/core";
import {
  CAPABILITY_FLAGS,
  readProfilePrinterLists,
  setProfilePrinterLists,
} from "@waitron/layouts";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  jobOrigin,
  nodeId as brandNodeId,
  seriesId as brandSeriesId,
  workingOrderId as brandWorkingOrderId,
} from "@waitron/shared";
import { nifWithControlLetter } from "@waitron/fiscal-verifactu/src/testing/seed.js";
import { deploymentEnvironment } from "./config.js";
import { readSettledTicket } from "./till-sale.js";
import { mountTillApi } from "./till-api.js";
import { mountDeviceApi } from "./device-api.js";
import { createPairingMode } from "./pairing-mode.js";
import { deletePrinter } from "./printer-delete.js";
import type { TradingContext } from "./trading-context.js";

import { createOpenOrder } from "./working-order-open.js";
import { decodeTicket, opensDrawer, printedLines } from "./testing/decode-ticket.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { listInvoicePrinter } from "./testing/invoice-printer.js";
import { claimJobs, printNextJob } from "./testing/venue-printing.js";
import { offerProducts } from "./testing/zone-offers.js";
import { readInvoiceDeliveries } from "./invoice-delivery-status.js";
import {
  claimInvoicePagePrint,
  renewInvoicePagePrint,
  reportInvoicePagePrint,
  type PagePrintJob,
} from "./invoice-page-print.js";
import { DEVICE_COOKIE } from "./device-session.js";
import { departments } from "@waitron/venue-service";
import { reserveInvoiceDelivery, startInvoiceEmail } from "./invoice-delivery.js";
import { claimInvoiceReceipt } from "./invoice-print.js";
import { invoiceMail } from "./invoice-mail.js";
import { runMailPass } from "./mail-sender.js";
import type { ReceiptDocumentInput } from "./receipt-document.js";
import { recordReceiptUndelivered } from "./receipt-undelivered.js";
import { provisionTestVenue } from "./testing/provision-test-venue.js";

const LOCALE = "es-ES";
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

let backend: FiscalBackend;
const clock: TrustedClock = {
  now: () => ({
    instant: new Date(),
    offsetMinutes: 0,
    confident: true,
    confidence: "anchored",
    anchorAgeSeconds: 0,
  }),
  anchor: () => {
    throw new Error("Unused anchor");
  },
  currentAnchor: () => null,
};

beforeAll(() => {
  backend = new VerifactuBackend({
    clock,
    db: suite.db,
    environment: deploymentEnvironment(process.env),
    deploymentEnvironment: deploymentEnvironment(process.env),
  });
});

interface Venue {
  /** Whether the till's mail transport check answers available; true unless a case says. */
  email: { transport: boolean | Error };
  logged: unknown[][];
  cfg: TradingContext;
  scriptCfg: TradingContext & { origin: ReturnType<typeof jobOrigin> };
  app: Hono;
  cookie: string;
  menuItemId: string;
  zoneId: string;
  staffId: string;
  agentId: string;
  receiptPrinterId: string;
  officeId: string;
}

let nifCounter = 0;
const NO_DRAWER = CAPABILITY_FLAGS.filter((flag) => flag !== "open-cash-drawer");
/** Any one of these lets a till email a sale's document. */
const EMAILS = [
  "print-receipt",
  "take-orders",
  "take-cash",
  "integrated-card-payment",
  "hand-keyed-card-payment",
] as const;
const NO_EMAIL = NO_DRAWER.filter((flag) => !EMAILS.some((action) => action === flag));

async function venue(): Promise<Venue> {
  nifCounter += 1;
  const result = await provisionTestVenue(suite.db, {
    taxId: nifWithControlLetter(65_000_000 + nifCounter),
    legalName: "Deli Invoices SL",
    admin: {
      pinHash: fixturePinHash("1234"),
      passwordHash: fixturePasswordHash("dashPass123"),
    },
  });
  const cfg: TradingContext = {
    nodeId: brandNodeId(result.nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
  };
  const scriptCfg = { ...cfg, origin: jobOrigin("operator_script") };
  const fixtures = await withTransaction(suite.db, async (tx) => {
    await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
    const menu = await createMenu(tx, { name: "Delicatessen" });
    const category = await createCategory(tx, { name: "Drinks" });
    await createProduct(tx, {
      categoryId: category.id,
      name: "Mineral water",
      pricingUnit: "each",
      unitPrice: "1.50",
    });
    await assignMenuToVenue(tx, menu.id);
    const available = (await listAvailableProducts(tx)).products;
    const offers = await offerProducts(tx, { orderStart: "counter" });
    const [staff] = await seedPersons(tx, {
      displayName: "Cashier",
      pinHash: fixturePinHash("5555"),
      role: "staff",
    });
    const [agent] = await tx
      .insert(printAgents)
      .values({ name: "Back office agent", tokenHash: "scrypt$x" })
      .returning({ id: printAgents.id });
    const receiptPrinter = await createPrinter(tx, {
      name: "Receipts",
      transport: "cloud_poll",
      pollId: `poll-${randomUUID()}`,
    });
    const officeId = await insertA4Printer(tx, {
      name: "Back office",
      host: "192.0.2.20",
      resolutionDpi: 600,
      agentId: agent!.id,
    });
    const receipt = { email: "invoices@example.test" };
    for (const { id } of await tx.select({ id: departments.id }).from(departments)) {
      await seedDepartmentReceipt(tx, id, receipt);
    }
    return {
      menuItemId: offers.offerFor(available.find((p) => p.pricingUnit === "each")!.id),
      zoneId: offers.zoneId,
      staffId: staff!.id,
      agentId: agent!.id,
      receiptPrinterId: receiptPrinter.id,
      officeId: officeId,
    };
  });
  const app = new Hono();
  const email: Venue["email"] = { transport: true };
  const logged: unknown[][] = [];
  mountRequestId(app, (...args) => logged.push(args), Date.now);
  mountTillApi(
    app,
    {
      admission: testTradingAdmission(),
      db: suite.db,
      backend,
      clock,
      cfg,
      secureCookies: false,
      venueLocale: LOCALE,
      invoiceEmailAvailable: () =>
        email.transport instanceof Error
          ? Promise.reject(email.transport)
          : Promise.resolve(email.transport),
    },
    (...args: unknown[]) => {
      logged.push(args);
    },
  );
  mountDeviceApi(
    app,
    { db: suite.db, cfg, secureCookies: false, pairingMode: createPairingMode() },
    () => {},
  );
  const v = { ...fixtures, email, logged, cfg, scriptCfg, app };
  return { ...v, cookie: await till(v) };
}

let tillCounter = 0;
/** A signed-in staff session on a new till whose profile lists `capabilities`, printing receipts
 * on `receiptPrinterId` (null: no receipt printer). */
async function till(
  v: Pick<Venue, "cfg" | "app" | "staffId" | "receiptPrinterId" | "officeId">,
  capabilities: readonly string[] = NO_DRAWER,
  receiptPrinterId: string | null = v.receiptPrinterId,
): Promise<string> {
  tillCounter += 1;
  const [profile] = await seedDeviceProfiles(suite.db, {
    name: `Till profile ${tillCounter}`,
    formFactor: "pos",
    capabilities,
  });
  const device = await enrolDeviceForTest(suite.db, v.cfg, {
    name: `Till ${tillCounter}`,
    profileId: profile!.id,
  });
  await withTransaction(suite.db, (tx) =>
    listInvoicePrinter(tx, { profileId: profile!.id, pagePrinterId: v.officeId, isDefault: true }),
  );
  await suite.db
    .update(devices)
    .set({ receiptPrinterId, paymentSlipPrinterId: receiptPrinterId })
    .where(eq(devices.id, device.deviceId));
  const login = await v.app.request("/api/session", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: `${DEVICE_COOKIE}=${device.deviceId}.${device.token}`,
    },
    body: JSON.stringify({ personId: v.staffId, pin: "5555" }),
  });
  expect(login.status).toBe(200);
  return `${login.headers.get("set-cookie")!.split(";")[0]!}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
}

/** A synthetic invoice for a new working order; full unless `full` is false. */
async function invoice(v: Venue, full = true): Promise<{ orderId: string; saleId: string }> {
  const orderId = randomUUID();
  return withTransaction(suite.db, async (tx) => {
    const [series] = await tx
      .select()
      .from(invoiceSeries)
      .where(eq(invoiceSeries.purpose, full ? "full" : "standard"));
    await createOpenOrder(
      tx,
      v.scriptCfg,
      orderId,
      [{ menuItemId: v.menuItemId, quantity: "1" }],
      null,
      { zoneId: v.zoneId },
    );
    const sale = await recordSale(tx, backend, {
      operationDescription: "Sale on premises",
      origin: jobOrigin("operator_script"),
      nodeId: v.cfg.nodeId,
      seriesId: brandSeriesId(series!.id),
      workingOrderId: brandWorkingOrderId(orderId),
      locale: LOCALE,
      invoiceLocales: [LOCALE],
      counterparty: full
        ? { taxId: "12345678Z", legalName: "Harbour Customer", countryCode: "ES" }
        : null,
      recipientAddress: full ? "9 Customer Street, Madrid" : null,
      total: "1.50",
      lines: [
        {
          lineNo: 1,
          name: "Mineral water",
          descriptions: { "es-ES": "Mineral water customer" },
          quantity: "1",
          unitPrice: "1.50",
          vatRate: "21",
          lineTotal: "1.50",
        },
      ],
      clock,
      settlement: { kind: "deferred" },
      operatorId: v.staffId,
    });
    return { orderId, saleId: sale.saleId };
  });
}

async function send(
  v: Venue,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  cookie?: string,
) {
  const response = await v.app.request(path, {
    method,
    headers: {
      cookie: cookie ?? v.cookie,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: (response.headers.get("content-type")?.includes("json")
      ? JSON.parse(text)
      : text) as Record<string, unknown> | null,
  };
}

const readStatus = (v: Venue, orderId: string, cookie?: string) =>
  send(v, "GET", `/api/sales/${orderId}/deliveries`, undefined, cookie);
const printInvoice = (
  v: Venue,
  orderId: string,
  requestKey: string = randomUUID(),
  cookie?: string,
  printerId: string = v.officeId,
) =>
  send(
    v,
    "POST",
    `/api/sales/${orderId}/deliveries`,
    { medium: "print", printerId, requestKey },
    cookie,
  );

async function upstairsOffice(v: Venue): Promise<string> {
  return withTransaction(suite.db, async (tx) => {
    const upstairsId = await insertA4Printer(tx, {
      name: "Upstairs office",
      host: "192.0.2.21",
      resolutionDpi: 600,
      agentId: v.agentId,
    });
    for (const { profileId } of await tx
      .selectDistinct({ profileId: devices.deviceProfileId })
      .from(devices)
      .where(sql`true`)) {
      await listInvoicePrinter(tx, { profileId, pagePrinterId: upstairsId, isDefault: false });
    }
    await tx
      .update(devices)
      .set({ invoicePrinterId: upstairsId })
      .where(sql`true`);
    return upstairsId;
  });
}
const toReceipt = (
  v: Venue,
  orderId: string,
  deliveryId: string,
  requestKey: string = randomUUID(),
  cookie?: string,
) =>
  send(
    v,
    "POST",
    `/api/sales/${orderId}/deliveries/${deliveryId}/to-receipt`,
    { requestKey },
    cookie,
  );

const refusal = (status: number, code: string) => ({
  status,
  body: { error: expect.objectContaining({ code }) },
});

const deviceProofDeliveries = [
  "receipt-retry",
  "print",
  "email",
  "to-receipt",
  "email-retry",
] as const;
type DeviceProofDelivery = (typeof deviceProofDeliveries)[number];

async function deliveryDeviceRequest(v: Venue, kind: DeviceProofDelivery) {
  const { orderId, saleId } = await invoice(v, kind !== "receipt-retry");
  if (kind === "receipt-retry") {
    expect((await send(v, "POST", `/api/sales/${orderId}/receipt`, {})).status).toBe(200);
    await suite.db
      .update(printJobs)
      .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS })
      .where(eq(printJobs.saleId, saleId));
    return { path: `/api/sales/${orderId}/receipt/retry`, body: {}, saleId };
  }
  const body = { requestKey: randomUUID() };
  if (kind === "print") {
    return {
      path: `/api/sales/${orderId}/deliveries`,
      body: { ...body, medium: "print", printerId: v.officeId },
      saleId,
    };
  }
  if (kind === "email") {
    return {
      path: `/api/sales/${orderId}/deliveries`,
      body: { ...body, medium: "email", recipient: "guest@example.test" },
      saleId,
    };
  }
  const delivery =
    kind === "email-retry"
      ? await endedEmail(v, orderId, "failed")
      : ((await printInvoice(v, orderId)).body!.id as string);
  return {
    path: `/api/sales/${orderId}/deliveries/${delivery}/${kind === "email-retry" ? "retry" : "to-receipt"}`,
    body,
    saleId,
  };
}

async function deliveryOverHttp(v: Venue, path: string, body: unknown, cookie: string) {
  const server = serve({ fetch: v.app.fetch, hostname: "127.0.0.1", port: 0 });
  try {
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error === undefined ? resolve() : reject(error)));
    });
  }
}

describe("invoice delivery request device proof over HTTP", () => {
  it.each(deviceProofDeliveries)(
    "refuses %s without device proof and changes nothing",
    async (kind) => {
      const v = await venue();
      const request = await deliveryDeviceRequest(v, kind);
      const before = {
        deliveries: await deliveryRows(request.saleId),
        jobs: await jobsOf(request.saleId),
      };
      expect(
        await deliveryOverHttp(v, request.path, request.body, v.cookie.split(";")[0]!),
      ).toEqual(refusal(401, "device.unauthorized"));
      expect({
        deliveries: await deliveryRows(request.saleId),
        jobs: await jobsOf(request.saleId),
      }).toEqual(before);
    },
  );

  it.each(deviceProofDeliveries)("serves %s with the matching enrolled device", async (kind) => {
    const v = await venue();
    const request = await deliveryDeviceRequest(v, kind);
    const answer = await deliveryOverHttp(v, request.path, request.body, v.cookie);
    expect(answer.status).toBe(200);
    if (kind === "receipt-retry") {
      const jobs = await jobsOf(request.saleId);
      expect(jobs).toHaveLength(2);
      expect(jobs[0]).toMatchObject({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS });
      expect(jobs[1]).toMatchObject({ id: answer.body.jobId, status: "queued", attempts: 0 });
    } else {
      const rows = await deliveryRows(request.saleId);
      expect(rows.at(-1)).toMatchObject({ status: "queued", personId: v.staffId });
      expect(answer.body.id).toBe(rows.at(-1)!.id);
    }
  });
});

async function deliveryRows(saleId: string) {
  return suite.db
    .select()
    .from(invoiceDeliveries)
    .where(eq(invoiceDeliveries.saleId, saleId))
    .orderBy(invoiceDeliveries.generation);
}

async function jobsOf(saleId: string) {
  return suite.db
    .select()
    .from(printJobs)
    .where(and(eq(printJobs.saleId, saleId), ne(printJobs.kind, "a4")))
    .orderBy(sql`${printJobs}.rowid`);
}

/** The office printer's agent claims the oldest due A4 delivery. */
async function agentClaims(v: Venue, now = new Date()): Promise<PagePrintJob> {
  const { job } = await withTransaction(suite.db, (tx) =>
    claimInvoicePagePrint(tx, v.agentId, now),
  );
  if (!job || !("claim" in job)) throw new Error("Expected an invoice");
  return job;
}

/** The agent claims the A4 delivery and is silent past its lease. */
async function lapsedClaim(v: Venue) {
  const job = await agentClaims(v);
  await suite.db
    .update(printJobs)
    .set({ claimedAt: new Date(Date.now() - 61_000).toISOString() })
    .where(eq(printJobs.id, job.jobId));
  return job;
}

/** A receipt original for the sale on the venue's receipt printer, set to `set`. */
async function receiptOriginal(
  v: Venue,
  saleId: string,
  set: Partial<typeof printJobs.$inferInsert> = {},
): Promise<string> {
  const job = await withTransaction(suite.db, (tx) =>
    enqueuePrintJob(tx, v.receiptPrinterId, new Uint8Array([27, 64]), null, {
      saleId,
      receiptCopy: false,
    }),
  );
  if (Object.keys(set).length > 0) {
    await suite.db.update(printJobs).set(set).where(eq(printJobs.id, job.jobId));
  }
  return job.jobId;
}

const SALE_LOCATION_READ = /from "sales" inner join "nodes"/;
const PRINTER_INFO_READ =
  /^select "id", "name", "kind", "portable", "active", (?:"has_cash_drawer", "paper_width", "resolution", "deleted_at", )?"held_by_device_id" from "printers"/;

type Prepared = { sql: string; params: unknown[] };

function invoicePrinterRead(id: string) {
  return ({ sql, params }: Prepared) =>
    sql.includes('"device_profiles"."printer_lists"') ||
    (PRINTER_INFO_READ.test(sql) && params.includes(id));
}
const RECEIPT_ORIGINAL_READ =
  /^select "print_jobs"\."sale_id", .* from "print_jobs" inner join "printers"/s;

/** `act`'s answer, and how many statements matching `pattern` the venue database prepared for it. */
async function readsDuring<T>(
  pattern: RegExp | ((statement: Prepared) => boolean),
  act: () => Promise<T>,
): Promise<{ answer: T; reads: number }> {
  const { answer, statements } = await statementsDuring(act);
  const matches = pattern instanceof RegExp ? ({ sql }: Prepared) => pattern.test(sql) : pattern;
  return { answer, reads: statements.filter(matches).length };
}

/** `act`'s answer, and the SQL and values of every statement the venue database prepared for it. */
async function statementsDuring<T>(
  act: () => Promise<T>,
): Promise<{ answer: T; statements: Prepared[] }> {
  const session = (
    suite.db as unknown as { session: { prepareQuery: (...args: unknown[]) => unknown } }
  ).session;
  const prepare = session.prepareQuery.bind(session);
  const statements: Prepared[] = [];
  const spy = vi.spyOn(session, "prepareQuery").mockImplementation((...args) => {
    statements.push(args[0] as Prepared);
    return prepare(...args);
  });
  try {
    return { answer: await act(), statements };
  } finally {
    spy.mockRestore();
  }
}

describe("GET /api/sales/:id/deliveries", () => {
  it("requires a session and a filed sale", async () => {
    const v = await venue();
    const { orderId } = await invoice(v);
    const denied = await v.app.request(`/api/sales/${orderId}/deliveries`);
    expect(denied.status).toBe(401);
    for (const id of [randomUUID(), "invalid"]) {
      expect(await readStatus(v, id)).toEqual(refusal(400, "sale.not_found"));
    }
  });

  it("answers the full invoice's delivery status, and null for a simplified invoice", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const answer = await readStatus(v, orderId);
    expect(answer.status).toBe(200);
    const offered = [{ id: v.officeId, name: "Back office", kind: "a4" as const }];
    expect(answer.body).toEqual(
      await withTransaction(suite.db, (tx) =>
        readInvoiceDeliveries(tx, saleId, { emailAvailable: true, printers: async () => offered }),
      ),
    );
    expect(answer.body).toMatchObject({
      current: null,
      actions: { print: { printers: offered, designation: "original" } },
    });
    const simplified = await invoice(v, false);
    expect(await readStatus(v, simplified.orderId)).toEqual({ status: 200, body: null });
  });

  it("shows a refused invoice email's address only to a proven till that can send it again", async () => {
    const v = await venue();
    const { orderId } = await invoice(v);
    const id = await endedEmail(v, orderId, "failed");
    const attempt = { id, status: "failed", invoiceRecipientEmail: CUSTOMER_EMAIL };
    expect(await readStatus(v, orderId)).toMatchObject({
      status: 200,
      body: {
        current: attempt,
        history: [attempt],
        actions: { retryOriginal: { medium: "email" } },
      },
    });
    const withoutPrint = await till(
      v,
      NO_DRAWER.filter((flag) => flag !== "print-receipt"),
    );
    const [session] = v.cookie.split(";");
    const otherDevice = (await till(v)).split(";")[1]!;
    for (const cookie of [withoutPrint, session!, `${session};${otherDevice}`]) {
      const restricted = await readStatus(v, orderId, cookie);
      expect(restricted).toMatchObject({
        status: 200,
        body: { current: { id }, history: [{ id }] },
      });
      expect(JSON.stringify(restricted.body)).not.toContain(CUSTOMER_EMAIL);
    }
  });

  it("offers the till's own invoice printer, not another A4 printer at the venue", async () => {
    const v = await venue();
    const { orderId } = await invoice(v);
    const upstairs = await upstairsOffice(v);
    expect((await readStatus(v, orderId)).body).toMatchObject({
      actions: {
        print: {
          printers: [{ id: upstairs, name: "Upstairs office", kind: "a4" }],
          designation: "original",
        },
      },
    });
  });

  it("offers nothing to print when the till has no invoice printer", async () => {
    const v = await venue();
    const { orderId } = await invoice(v);
    await suite.db
      .update(deviceProfiles)
      .set({ printerLists: sql`json_remove(${deviceProfiles.printerLists}, '$.invoice')` });
    expect((await readStatus(v, orderId)).body).toMatchObject({ actions: { print: null } });
  });

  it("ends a lapsed A4 claim before reading, so the attempt reads uncertain and can be retried", async () => {
    const v = await venue();
    const { orderId } = await invoice(v);
    const emailId = await endedEmail(v, orderId, "failed");
    const queued = await printInvoice(v, orderId);
    await lapsedClaim(v);
    const answer = await readStatus(v, orderId);
    expect(answer.body).toMatchObject({
      current: { id: queued.body!.id, status: "unknown", failureCode: "timeout" },
      actions: { retryOriginal: { medium: "a4" } },
      history: [{ id: queued.body!.id }, { id: emailId, invoiceRecipientEmail: CUSTOMER_EMAIL }],
    });
  });
});

describe("POST /api/sales/:id/deliveries (print on A4)", () => {
  it("requires a session and the device's print-receipt action, writing nothing", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const denied = await v.app.request(`/api/sales/${orderId}/deliveries`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ medium: "print", printerId: v.officeId, requestKey: randomUUID() }),
    });
    expect(denied.status).toBe(401);
    const restricted = await till(
      v,
      NO_DRAWER.filter((flag) => flag !== "print-receipt"),
    );
    expect(await printInvoice(v, orderId, randomUUID(), restricted)).toEqual({
      status: 403,
      body: { error: { code: "device.forbidden_action", params: { action: "invoice_delivery" } } },
    });
    expect(await deliveryRows(saleId)).toEqual([]);
  });

  it.each([
    ["a missing medium", { requestKey: randomUUID() }, "medium"],
    ["an unknown medium", { medium: "fax", requestKey: randomUUID() }, "medium"],
    ["the retired A4 medium", { medium: "a4", requestKey: randomUUID() }, "medium"],
    ["a missing request key", { medium: "print", printerId: "office" }, "requestKey"],
    [
      "a request key that is not an id",
      { medium: "print", printerId: "office", requestKey: "again" },
      "requestKey",
    ],
    ["a missing printer", { medium: "print", requestKey: randomUUID() }, "printerId"],
    [
      "a printer that is not an id",
      { medium: "print", printerId: "office-1", requestKey: randomUUID() },
      "printerId",
    ],
  ])("refuses %s as an invalid request, writing nothing", async (_what, body, field) => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const sent =
      (body as { printerId?: unknown }).printerId === "office"
        ? { ...body, printerId: v.officeId }
        : body;
    expect(await send(v, "POST", `/api/sales/${orderId}/deliveries`, sent)).toEqual({
      status: 400,
      body: { error: { code: "management.request_invalid", params: { field } } },
    });
    expect(await deliveryRows(saleId)).toEqual([]);
  });

  it("queues an original on the till's invoice printer for the signed-in staff member", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const answer = await printInvoice(v, orderId);
    expect(answer.status).toBe(200);
    const [row, ...more] = await deliveryRows(saleId);
    expect(more).toEqual([]);
    expect(row).toMatchObject({
      medium: "a4",
      designation: "original",
      status: "queued",
      printerId: v.officeId,
      personId: v.staffId,
      generation: 1,
    });
    expect(answer.body).toEqual({
      id: row!.id,
      medium: "a4",
      designation: "original",
      status: "queued",
      failureCode: null,
      requestedAt: row!.createdAt,
      at: row!.createdAt,
      personId: v.staffId,
      printerHold: null,
      lateSuccess: false,
    });
  });

  it("answers a replayed request key with the same row, writing no second one", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const key = randomUUID();
    const first = await printInvoice(v, orderId, key);
    const again = await printInvoice(v, orderId, key);
    expect(again).toEqual(first);
    expect(await deliveryRows(saleId)).toHaveLength(1);
  });

  it("refuses a request key reused once the till's invoice printer changed, writing nothing", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const key = randomUUID();
    expect((await printInvoice(v, orderId, key)).status).toBe(200);
    const rows = await deliveryRows(saleId);
    const upstairs = await upstairsOffice(v);
    expect(await printInvoice(v, orderId, key, undefined, upstairs)).toEqual({
      status: 409,
      body: { error: { code: "submission.id_reused", params: { submissionId: key } } },
    });
    expect(await deliveryRows(saleId)).toEqual(rows);
    expect(rows).toEqual([expect.objectContaining({ medium: "a4", printerId: v.officeId })]);
  });

  it("refuses an A4 request whose key already switched to paper, changing nothing", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const a4 = (await printInvoice(v, orderId)).body!.id as string;
    const key = randomUUID();
    expect((await toReceipt(v, orderId, a4, key)).status).toBe(200);
    const rows = await deliveryRows(saleId);
    const jobs = await jobsOf(saleId);
    expect(await printInvoice(v, orderId, key)).toEqual({
      status: 409,
      body: { error: { code: "submission.id_reused", params: { submissionId: key } } },
    });
    expect(await deliveryRows(saleId)).toEqual(rows);
    expect(await jobsOf(saleId)).toEqual(jobs);
  });

  it("refuses a second attempt while one is active", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    await printInvoice(v, orderId);
    const before = await deliveryRows(saleId);
    expect(await printInvoice(v, orderId)).toEqual(refusal(409, "invoice_delivery.active"));
    expect(await deliveryRows(saleId)).toEqual(before);
  });

  it("refuses while a receipt original is still printing, which no delivery row tracks", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    await receiptOriginal(v, saleId);
    expect(await printInvoice(v, orderId)).toEqual(refusal(409, "invoice_delivery.active"));
    expect(await deliveryRows(saleId)).toEqual([]);
  });

  it("refuses a simplified invoice", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v, false);
    expect(await printInvoice(v, orderId)).toEqual(
      refusal(409, "invoice_delivery.full_invoice_required"),
    );
    expect(await deliveryRows(saleId)).toEqual([]);
  });

  it("prints on the till's own invoice printer, and refuses another A4 printer at the venue", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const upstairs = await upstairsOffice(v);
    expect(await printInvoice(v, orderId, randomUUID(), undefined, v.officeId)).toEqual(
      refusal(409, "invoice_delivery.printer_invalid"),
    );
    expect(await printInvoice(v, orderId, randomUUID(), undefined, randomUUID())).toEqual(
      refusal(409, "invoice_delivery.printer_invalid"),
    );
    expect(await deliveryRows(saleId)).toEqual([]);
    expect((await printInvoice(v, orderId, randomUUID(), undefined, upstairs)).status).toBe(200);
    expect(await deliveryRows(saleId)).toEqual([
      expect.objectContaining({ medium: "a4", printerId: upstairs }),
    ]);
  });

  it("prints on its invoice printer named in upper case", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const answer = await printInvoice(
      v,
      orderId,
      randomUUID(),
      undefined,
      v.officeId.toUpperCase(),
    );
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    expect(await deliveryRows(saleId)).toEqual([
      expect.objectContaining({ medium: "a4", printerId: v.officeId }),
    ]);
  });

  it("refuses its invoice printer once it is switched off, with no other printer standing in", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const upstairs = await upstairsOffice(v);
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, upstairs));
    expect((await readStatus(v, orderId)).body).toMatchObject({ actions: { print: null } });
    for (const printerId of [upstairs, v.officeId]) {
      expect(await printInvoice(v, orderId, randomUUID(), undefined, printerId)).toEqual(
        refusal(409, "invoice_delivery.printer_invalid"),
      );
    }
    expect(await deliveryRows(saleId)).toEqual([]);
  });

  it("refuses when the till has no invoice printer", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    await suite.db
      .update(deviceProfiles)
      .set({ printerLists: sql`json_remove(${deviceProfiles.printerLists}, '$.invoice')` });
    expect(await printInvoice(v, orderId)).toEqual(
      refusal(409, "invoice_delivery.printer_invalid"),
    );
    expect(await deliveryRows(saleId)).toEqual([]);
  });

  it("retries an off-list A4 original from the till even after the printer is unreachable", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const unrelated = await upstairsOffice(v);
    await suite.db.update(devices).set({ invoicePrinterId: null });
    await suite.db
      .update(deviceProfiles)
      .set({ printerLists: sql`json_remove(${deviceProfiles.printerLists}, '$.invoice')` });
    const sender = await till(v);
    expect((await printInvoice(v, orderId, randomUUID(), sender)).status).toBe(200);
    await lapsedClaim(v);

    const offer = { id: v.officeId, name: "Back office", kind: "a4" };
    expect((await readStatus(v, orderId)).body).toMatchObject({
      current: { status: "unknown" },
      actions: { print: null, retryA4: offer },
    });
    const sessionOnly = v.cookie.split(";")[0]!;
    expect((await readStatus(v, orderId, sessionOnly)).body!.actions).not.toHaveProperty("retryA4");
    expect(await printInvoice(v, orderId, randomUUID(), undefined, unrelated)).toEqual(
      refusal(409, "invoice_delivery.printer_invalid"),
    );
    expect((await printInvoice(v, orderId)).body).toMatchObject({
      designation: "original",
      status: "queued",
    });
    expect((await readStatus(v, orderId)).body!.actions).not.toHaveProperty("retryA4");
    const retry = await agentClaims(v);
    await withTransaction(suite.db, (tx) =>
      reportInvoicePagePrint(tx, retry.claim, {
        status: "failed",
        failureCode: "printer_unreachable",
      }),
    );
    expect((await readStatus(v, orderId)).body).toMatchObject({
      current: { status: "failed", failureCode: "printer_unreachable" },
      actions: { print: null, retryA4: offer },
    });
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, v.officeId));
    expect((await readStatus(v, orderId)).body!.actions).not.toHaveProperty("retryA4");
    expect(await printInvoice(v, orderId)).toEqual(
      refusal(409, "invoice_delivery.printer_invalid"),
    );
    await suite.db.update(printers).set({ active: true }).where(eq(printers.id, v.officeId));
    expect((await printInvoice(v, orderId)).status).toBe(200);
    const last = await agentClaims(v);
    await withTransaction(suite.db, (tx) =>
      reportInvoicePagePrint(tx, last.claim, { status: "sent" }),
    );
    const [lastDelivery] = await deliveryRows(saleId).then((rows) => rows.slice(-1));
    expect(lastDelivery).toMatchObject({
      printerId: v.officeId,
      printJobId: last.jobId,
      designation: "original",
      status: "sent",
    });
    expect((await readStatus(v, orderId)).body!.actions).not.toHaveProperty("retryA4");
  });

  it("withdraws the off-list A4 offer when an earlier original reports that it printed", async () => {
    const v = await venue();
    const { orderId } = await invoice(v);
    await suite.db
      .update(deviceProfiles)
      .set({ printerLists: sql`json_remove(${deviceProfiles.printerLists}, '$.invoice')` });
    const sender = await till(v);
    expect((await printInvoice(v, orderId, randomUUID(), sender)).status).toBe(200);
    const first = await lapsedClaim(v);
    expect((await printInvoice(v, orderId)).status).toBe(200);
    await withTransaction(suite.db, (tx) =>
      reportInvoicePagePrint(tx, first.claim, { status: "sent" }),
    );
    await lapsedClaim(v);
    const status = (await readStatus(v, orderId)).body!;
    expect(status).toMatchObject({
      current: { status: "unknown" },
      history: [{ lateSuccess: false }, { lateSuccess: true }],
    });
    expect(status.actions).not.toHaveProperty("retryA4");
    expect(await printInvoice(v, orderId)).toEqual(
      refusal(409, "invoice_delivery.printer_invalid"),
    );
  });

  it("gives one attempt to two tills racing", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const other = await till(v);
    const answers = await Promise.all([
      printInvoice(v, orderId),
      printInvoice(v, orderId, randomUUID(), other),
    ]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect(answers.find((answer) => answer.status === 409)).toEqual(
      refusal(409, "invoice_delivery.active"),
    );
    expect(await deliveryRows(saleId)).toHaveLength(1);
  });

  it("prints a duplicate on A4 once a paper original has printed", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    await receiptOriginal(v, saleId, { status: "done", attempts: 1 });
    const answer = await printInvoice(v, orderId);
    expect(answer.body).toMatchObject({ medium: "a4", designation: "duplicate", status: "queued" });
  });

  it("makes a paper copy a duplicate once the A4 original has printed", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    await printInvoice(v, orderId);
    const job = await agentClaims(v);
    await withTransaction(suite.db, (tx) =>
      reportInvoicePagePrint(tx, job.claim, { status: "sent" }),
    );
    const reprint = await send(v, "POST", `/api/sales/${orderId}/reprint`, {});
    expect(reprint.status).toBe(200);
    const rows = await deliveryRows(saleId);
    expect(rows.map((row) => [row.medium, row.designation, row.status])).toEqual([
      ["a4", "original", "sent"],
      ["receipt", "duplicate", "queued"],
    ]);
  });

  it("prints an original again after an A4 attempt failed", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    await printInvoice(v, orderId);
    const job = await agentClaims(v);
    await withTransaction(suite.db, (tx) =>
      reportInvoicePagePrint(tx, job.claim, {
        status: "failed",
        failureCode: "printer_unreachable",
      }),
    );
    const answer = await printInvoice(v, orderId);
    expect(answer.body).toMatchObject({ designation: "original", status: "queued" });
    expect((await deliveryRows(saleId)).map((row) => row.status)).toEqual(["failed", "queued"]);
  });

  it("ends a lapsed A4 claim first, then prints an original again after the uncertain attempt", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    await printInvoice(v, orderId);
    await lapsedClaim(v);
    const answer = await printInvoice(v, orderId);
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({ designation: "original", status: "queued" });
    expect(
      (await deliveryRows(saleId)).map((row) => [row.status, row.failureCode, row.generation]),
    ).toEqual([
      ["unknown", "timeout", 1],
      ["queued", null, 2],
    ]);
  });
});

/** A 58mm receipt printer listed on every till profile and chosen by every till for invoices. */
async function invoiceReceiptPrinter(): Promise<string> {
  return withTransaction(suite.db, async (tx) => {
    const printer = await createPrinter(tx, {
      name: "Counter invoices",
      transport: "cloud_poll",
      pollId: `poll-${randomUUID()}`,
      paperWidth: "58mm",
    });
    for (const { profileId } of await tx
      .selectDistinct({ profileId: devices.deviceProfileId })
      .from(devices)
      .where(sql`true`)) {
      await listInvoicePrinter(tx, { profileId, printerId: printer.id, isDefault: false });
    }
    await tx
      .update(devices)
      .set({ invoicePrinterId: printer.id })
      .where(sql`true`);
    return printer.id;
  });
}

describe("a receipt printer as the till's invoice printer", () => {
  it("saves the authenticated Equipment choice, offers it and prints there without opening a drawer", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const counter = await invoiceReceiptPrinter();
    const select = async (selection: unknown) => {
      const response = await v.app.request("/api/device/equipment", {
        method: "PUT",
        headers: { cookie: v.cookie, "content-type": "application/json" },
        body: JSON.stringify({ role: "invoice", selection, via: "list" }),
      });
      const body = await response.json();
      expect(response.status).toBe(200);
      return body;
    };
    await select("default");
    expect((await readStatus(v, orderId)).body).toMatchObject({
      actions: { print: { printers: [{ id: v.officeId, kind: "a4" }] } },
    });
    expect(await select({ id: counter })).toMatchObject({
      roles: expect.arrayContaining([
        expect.objectContaining({
          role: "invoice",
          selection: "item",
          resolved: expect.objectContaining({ id: counter }),
        }),
      ]),
    });
    expect((await readStatus(v, orderId)).body).toMatchObject({
      actions: { print: { printers: [{ id: counter, kind: "receipt" }] } },
    });
    expect(await deliveryRows(saleId)).toEqual([]);
    expect(await jobsOf(saleId)).toEqual([]);
    expect((await printInvoice(v, orderId, randomUUID(), undefined, counter)).status).toBe(200);
    const jobs = await jobsOf(saleId);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ printerId: counter, kind: "document", receiptCopy: false });
    expect(opensDrawer(jobs[0]!.payload)).toBe(false);
  });

  it("is offered as a receipt printer", async () => {
    const v = await venue();
    const { orderId } = await invoice(v);
    const counter = await invoiceReceiptPrinter();
    expect((await readStatus(v, orderId)).body).toMatchObject({
      actions: {
        print: {
          printers: [{ id: counter, name: "Counter invoices", kind: "receipt" }],
          designation: "original",
        },
      },
    });
  });

  it("queues the full invoice as an original document job on that printer, never the receipt printer, opening no drawer", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const counter = await invoiceReceiptPrinter();
    const answer = await printInvoice(v, orderId, randomUUID(), undefined, counter);
    expect(answer.status).toBe(200);
    const [job, ...moreJobs] = await jobsOf(saleId);
    expect(moreJobs).toEqual([]);
    expect(job).toMatchObject({ printerId: counter, kind: "document", receiptCopy: false });
    const [row, ...moreRows] = await deliveryRows(saleId);
    expect(moreRows).toEqual([]);
    expect(row).toMatchObject({
      medium: "receipt",
      designation: "original",
      status: "queued",
      printJobId: job!.id,
      personId: v.staffId,
    });
    expect(answer.body).toMatchObject({ id: row!.id, medium: "receipt", designation: "original" });
    const lines = printedLines(job!.payload);
    const printed = lines.join(" ").replace(/\s+/g, " ");
    const { invoiceNumber } = await withTransaction(suite.db, (tx) =>
      readSettledTicket(backend, tx, v.cfg, orderId),
    );
    expect(printed).toContain(`FACTURA ${invoiceNumber}`);
    expect(printed).toContain("Cliente Harbour Customer");
    expect(printed).toContain("NIF: 12345678Z");
    expect(printed).toContain("9 Customer Street, Madrid");
    expect(printed).not.toContain("DUPLICADO");
    expect(lines.every((line) => line.length <= columnsFor("58mm"))).toBe(true);
    expect(opensDrawer(job!.payload)).toBe(false);
  });

  it("queues a duplicate copy once the original has printed", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    await receiptOriginal(v, saleId, { status: "done", attempts: 1 });
    const counter = await invoiceReceiptPrinter();
    const answer = await printInvoice(v, orderId, randomUUID(), undefined, counter);
    expect(answer.body).toMatchObject({ medium: "receipt", designation: "duplicate" });
    const [, copy, ...more] = await jobsOf(saleId);
    expect(more).toEqual([]);
    expect(copy).toMatchObject({ printerId: counter, kind: "document", receiptCopy: true });
    expect(decodeTicket(copy!.payload)).toContain("DUPLICADO");
    expect(opensDrawer(copy!.payload)).toBe(false);
    expect(
      await suite.db.select().from(receiptReprints).where(eq(receiptReprints.saleId, saleId)),
    ).toEqual([]);
    expect((await deliveryRows(saleId)).map((row) => row.printJobId)).toEqual([copy!.id]);
  });

  it("answers a replayed request key with the same attempt, queueing nothing more", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const counter = await invoiceReceiptPrinter();
    const key = randomUUID();
    const first = await printInvoice(v, orderId, key, undefined, counter);
    expect(first.status).toBe(200);
    expect(await printInvoice(v, orderId, key, undefined, counter)).toEqual(first);
    expect(await jobsOf(saleId)).toHaveLength(1);
    expect(await deliveryRows(saleId)).toHaveLength(1);
  });

  it("replays a sending receipt with the claim time from its print job", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const counter = await invoiceReceiptPrinter();
    const key = randomUUID();
    const first = await printInvoice(v, orderId, key, undefined, counter);
    expect(first.status).toBe(200);
    const [job] = await jobsOf(saleId);
    const now = new Date();
    await withTransaction(suite.db, async (tx) => {
      await tx
        .update(printJobs)
        .set({ status: "printing", claimedBy: v.agentId })
        .where(eq(printJobs.id, job!.id));
      expect(await claimInvoiceReceipt(tx, job!.id, v.agentId, now)).toBeDefined();
    });
    expect(await printInvoice(v, orderId, key, undefined, counter)).toEqual({
      status: 200,
      body: { ...first.body, status: "sending", at: now.toISOString() },
    });
    expect(await jobsOf(saleId)).toHaveLength(1);
    expect(await deliveryRows(saleId)).toHaveLength(1);
  });

  it("refuses a request key reused once the till's invoice printer changed to A4, queueing nothing", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const counter = await invoiceReceiptPrinter();
    const key = randomUUID();
    expect((await printInvoice(v, orderId, key, undefined, counter)).status).toBe(200);
    const rows = await deliveryRows(saleId);
    const jobs = await jobsOf(saleId);
    const upstairs = await upstairsOffice(v);
    expect(await printInvoice(v, orderId, key, undefined, upstairs)).toEqual({
      status: 409,
      body: { error: { code: "submission.id_reused", params: { submissionId: key } } },
    });
    expect(await deliveryRows(saleId)).toEqual(rows);
    expect(await jobsOf(saleId)).toEqual(jobs);
  });

  it("refuses the till's receipt printer, which is not its invoice printer", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    await invoiceReceiptPrinter();
    expect(await printInvoice(v, orderId, randomUUID(), undefined, v.receiptPrinterId)).toEqual(
      refusal(409, "invoice_delivery.printer_invalid"),
    );
    expect(await jobsOf(saleId)).toEqual([]);
  });

  it("adds an original after an earlier one failed for good, and the status and the receipt retry agree it is the original", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const earlier = await receiptOriginal(v, saleId, {
      status: "failed",
      attempts: MAX_DELIVERY_ATTEMPTS,
    });
    const counter = await invoiceReceiptPrinter();
    const printed = await printInvoice(v, orderId, randomUUID(), undefined, counter);
    expect(printed.body).toMatchObject({ medium: "receipt", designation: "original" });
    const [, original] = await jobsOf(saleId);
    expect(original).toMatchObject({ printerId: counter, receiptCopy: false });
    await suite.db
      .update(printJobs)
      .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS })
      .where(eq(printJobs.id, original!.id));
    await suite.db
      .update(invoiceDeliveries)
      .set({
        status: "failed",
        failureCode: "transport_failed",
        reportedAt: new Date().toISOString(),
      })
      .where(eq(invoiceDeliveries.printJobId, original!.id));
    const status = await readStatus(v, orderId);
    expect(status.body).toMatchObject({
      current: { id: printed.body!.id, medium: "receipt", status: "failed" },
      originalPrinterId: counter,
      actions: { retryOriginal: { medium: "receipt" } },
    });
    expect((await send(v, "GET", `/api/sales/${orderId}/receipt`)).body).toEqual({
      status: "failed",
      jobId: original!.id,
      canRetry: true,
    });
    const retried = await send(v, "POST", `/api/sales/${orderId}/receipt/retry`, {});
    expect(retried.status).toBe(200);
    const resent = (await jobsOf(saleId)).find((job) => job.id === retried.body!.jobId);
    expect(resent).toMatchObject({ resendOf: original!.id, printerId: counter });
    expect(resent!.resendOf).not.toBe(earlier);
  });

  /** Ends the job and the delivery row that tracks it as failed for good. */
  async function failForGood(jobId: string): Promise<void> {
    await suite.db
      .update(printJobs)
      .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS })
      .where(eq(printJobs.id, jobId));
    await suite.db
      .update(invoiceDeliveries)
      .set({
        status: "failed",
        failureCode: "transport_failed",
        reportedAt: new Date().toISOString(),
      })
      .where(eq(invoiceDeliveries.printJobId, jobId));
  }

  /** The till prints the original on `counter`, and it fails for good. */
  async function failedOriginalOn(v: Venue, orderId: string, saleId: string, counter: string) {
    expect((await printInvoice(v, orderId, randomUUID(), undefined, counter)).status).toBe(200);
    const [original] = await jobsOf(saleId);
    await failForGood(original!.id);
    return original!;
  }

  async function withdraw(v: Venue, counter: string): Promise<string> {
    const upstairs = await upstairsOffice(v);
    await withTransaction(suite.db, async (tx) => {
      for (const { profileId } of await tx
        .selectDistinct({ profileId: devices.deviceProfileId })
        .from(devices)
        .where(sql`true`)) {
        const lists = await readProfilePrinterLists(tx, profileId!);
        await setProfilePrinterLists(tx, profileId!, {
          ...lists,
          invoicePrinterIds: lists.invoicePrinterIds.filter((id) => id !== counter),
        });
      }
    });
    return upstairs;
  }

  it("neither offers nor accepts the receipt retry of an original on a printer the till no longer prints invoices on", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const counter = await invoiceReceiptPrinter();
    const original = await failedOriginalOn(v, orderId, saleId, counter);
    const upstairs = await withdraw(v, counter);
    expect((await readStatus(v, orderId)).body).toMatchObject({
      current: { medium: "receipt", status: "failed" },
      originalPrinterId: counter,
      actions: {
        retryOriginal: null,
        print: { printers: [{ id: upstairs, kind: "a4" }], designation: "original" },
      },
    });
    expect(await send(v, "GET", `/api/sales/${orderId}/receipt`)).toEqual({
      status: 200,
      body: { status: "failed", jobId: original.id, canRetry: true, printerWithdrawn: true },
    });
    const jobs = await jobsOf(saleId);
    const rows = await deliveryRows(saleId);
    expect(await send(v, "POST", `/api/sales/${orderId}/receipt/retry`, {})).toEqual(
      refusal(409, "invoice_delivery.printer_invalid"),
    );
    expect(await jobsOf(saleId)).toEqual(jobs);
    expect(await deliveryRows(saleId)).toEqual(rows);
  });

  it("still refuses the retry on a withdrawn printer after a resend took over the waiting delivery", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const counter = await invoiceReceiptPrinter();
    expect((await printInvoice(v, orderId, randomUUID(), undefined, counter)).status).toBe(200);
    const [original] = await jobsOf(saleId);
    // As a waiting original ends when a later payment cannot be added to it.
    await suite.db
      .update(printJobs)
      .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS, lastError: "receipt.out_of_date" })
      .where(eq(printJobs.id, original!.id));
    const retried = await send(v, "POST", `/api/sales/${orderId}/receipt/retry`, {});
    expect(retried.status).toBe(200);
    const resent = (retried.body as { jobId: string }).jobId;
    expect(await deliveryRows(saleId)).toEqual([
      expect.objectContaining({ printJobId: resent, printerChosen: true, status: "queued" }),
    ]);
    await failForGood(resent);
    await withdraw(v, counter);

    expect(await send(v, "GET", `/api/sales/${orderId}/receipt`)).toEqual({
      status: 200,
      body: { status: "failed", jobId: resent, canRetry: true, printerWithdrawn: true },
    });
    expect(await send(v, "POST", `/api/sales/${orderId}/receipt/retry`, {})).toEqual(
      refusal(409, "invoice_delivery.printer_invalid"),
    );
  });

  it("refuses the retry of a resend once its original's printer is no longer the till's", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const counter = await invoiceReceiptPrinter();
    await failedOriginalOn(v, orderId, saleId, counter);
    const retried = await send(v, "POST", `/api/sales/${orderId}/receipt/retry`, {});
    expect(retried.status).toBe(200);
    await failForGood(retried.body!.jobId as string);
    expect((await readStatus(v, orderId)).body).toMatchObject({
      actions: { retryOriginal: { medium: "receipt" } },
    });
    await withdraw(v, counter);
    expect((await readStatus(v, orderId)).body).toMatchObject({
      actions: { retryOriginal: null },
    });
    const jobs = await jobsOf(saleId);
    expect(await send(v, "POST", `/api/sales/${orderId}/receipt/retry`, {})).toEqual(
      refusal(409, "invoice_delivery.printer_invalid"),
    );
    expect(await jobsOf(saleId)).toEqual(jobs);
  });

  it("switches a waiting A4 original to paper on the till's invoice printer the receipt original went to", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const counter = await invoiceReceiptPrinter();
    const original = await failedOriginalOn(v, orderId, saleId, counter);
    // Queued from Orders, which may print on any printer at the location.
    const a4 = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, saleId, {
        requestKey: randomUUID(),
        personId: v.staffId,
        medium: "a4",
        pagePrinterId: v.officeId,
      }),
    );
    expect((await readStatus(v, orderId)).body).toMatchObject({
      actions: { receiptInstead: { deliveryId: a4.id } },
    });
    const switched = await toReceipt(v, orderId, a4.id);
    expect(switched).toMatchObject({ status: 200, body: { medium: "receipt" } });
    expect((await jobsOf(saleId)).at(-1)).toMatchObject({
      resendOf: original.id,
      printerId: counter,
    });
  });

  it("does not switch a waiting A4 original to a receipt original on a printer the till no longer prints invoices on", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const counter = await invoiceReceiptPrinter();
    await failedOriginalOn(v, orderId, saleId, counter);
    const upstairs = await withdraw(v, counter);
    const a4 = await printInvoice(v, orderId, randomUUID(), undefined, upstairs);
    expect(a4.body).toMatchObject({ medium: "a4", designation: "original", status: "queued" });
    expect((await readStatus(v, orderId)).body).toMatchObject({
      actions: { receiptInstead: null },
    });
    const jobs = await jobsOf(saleId);
    const rows = await deliveryRows(saleId);
    expect(await toReceipt(v, orderId, a4.body!.id as string)).toEqual(
      refusal(409, "invoice_delivery.printer_invalid"),
    );
    expect(await jobsOf(saleId)).toEqual(jobs);
    expect(await deliveryRows(saleId)).toEqual(rows);
  });

  it("refuses paper instead as the receipt retry does once the original's printer was deleted", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const counter = await invoiceReceiptPrinter();
    const original = await failedOriginalOn(v, orderId, saleId, counter);
    const upstairs = await withdraw(v, counter);
    await withTransaction(suite.db, (tx) => deletePrinter(tx, counter));
    expect((await send(v, "GET", `/api/sales/${orderId}/receipt`)).body).toEqual({
      status: "failed",
      jobId: original.id,
      canRetry: false,
      failureCode: "printer.deleted",
    });
    const a4 = await printInvoice(v, orderId, randomUUID(), undefined, upstairs);
    expect(a4.body).toMatchObject({ medium: "a4", designation: "original", status: "queued" });
    const jobs = await jobsOf(saleId);
    const rows = await deliveryRows(saleId);
    expect(await toReceipt(v, orderId, a4.body!.id as string)).toEqual({
      status: 409,
      body: {
        error: expect.objectContaining({
          code: "print_job.not_resendable",
          params: { id: original.id },
        }),
      },
    });
    expect(await send(v, "POST", `/api/sales/${orderId}/receipt/retry`, {})).toEqual({
      status: 409,
      body: {
        error: expect.objectContaining({
          code: "print_job.not_resendable",
          params: { id: original.id },
        }),
      },
    });
    expect(await jobsOf(saleId)).toEqual(jobs);
    expect(await deliveryRows(saleId)).toEqual(rows);
  });

  it("still retries a receipt original sent to the till's receipt printer, after the till switched to another receipt printer", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const original = await receiptOriginal(v, saleId, {
      status: "failed",
      attempts: MAX_DELIVERY_ATTEMPTS,
    });
    const replacement = await withTransaction(suite.db, (tx) =>
      createPrinter(tx, {
        name: "New receipts",
        transport: "cloud_poll",
        pollId: `poll-${randomUUID()}`,
      }),
    );
    await suite.db
      .update(devices)
      .set({ receiptPrinterId: replacement.id })
      .where(sql`true`);
    expect((await readStatus(v, orderId)).body).toMatchObject({
      actions: { retryOriginal: { medium: "receipt" } },
    });
    const retried = await send(v, "POST", `/api/sales/${orderId}/receipt/retry`, {});
    expect(retried.status).toBe(200);
    expect((await jobsOf(saleId)).find((job) => job.id === retried.body!.jobId)).toMatchObject({
      resendOf: original,
      printerId: v.receiptPrinterId,
    });
  });
});

describe("POST /api/sales/:id/deliveries/:deliveryId/to-receipt (paper instead)", () => {
  async function queuedA4(v: Venue) {
    const sale = await invoice(v);
    const answer = await printInvoice(v, sale.orderId);
    return { ...sale, a4: answer.body!.id as string };
  }

  it("requires a session and the device's print-receipt action, writing nothing", async () => {
    const v = await venue();
    const { orderId, saleId, a4 } = await queuedA4(v);
    const before = await deliveryRows(saleId);
    const denied = await v.app.request(`/api/sales/${orderId}/deliveries/${a4}/to-receipt`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestKey: randomUUID() }),
    });
    expect(denied.status).toBe(401);
    const restricted = await till(
      v,
      NO_DRAWER.filter((flag) => flag !== "print-receipt"),
    );
    expect(await toReceipt(v, orderId, a4, randomUUID(), restricted)).toEqual({
      status: 403,
      body: {
        error: {
          code: "device.forbidden_action",
          params: { action: "invoice_delivery_to_receipt" },
        },
      },
    });
    expect(await deliveryRows(saleId)).toEqual(before);
    expect(await jobsOf(saleId)).toEqual([]);
  });

  it("refuses a request key that is not an id", async () => {
    const v = await venue();
    const { orderId, saleId, a4 } = await queuedA4(v);
    expect(await toReceipt(v, orderId, a4, "again")).toEqual({
      status: 400,
      body: { error: { code: "management.request_invalid", params: { field: "requestKey" } } },
    });
    expect(await jobsOf(saleId)).toEqual([]);
  });

  it("ends the waiting A4 original as switched and queues a receipt original on the till's printer", async () => {
    const v = await venue();
    const { orderId, saleId, a4 } = await queuedA4(v);
    const key = randomUUID();
    const answer = await toReceipt(v, orderId, a4, key);
    expect(answer.status).toBe(200);
    const [job, ...moreJobs] = await jobsOf(saleId);
    expect(moreJobs).toEqual([]);
    expect(job).toMatchObject({
      printerId: v.receiptPrinterId,
      kind: "document",
      receiptCopy: false,
      status: "queued",
    });
    const rows = await deliveryRows(saleId);
    expect(
      (await suite.db.select().from(printJobs).where(eq(printJobs.id, rows[0]!.printJobId!)))[0],
    ).toMatchObject({ claimedAt: null });
    expect(rows).toEqual([
      expect.objectContaining({
        id: a4,
        medium: "a4",
        status: "failed",
        failureCode: "switched",
      }),
      expect.objectContaining({
        medium: "receipt",
        designation: "original",
        status: "queued",
        printJobId: job!.id,
        requestKey: key,
        personId: v.staffId,
        generation: 2,
      }),
    ]);
    const [ended] = await suite.db
      .select()
      .from(printJobs)
      .where(eq(printJobs.id, rows[0]!.printJobId!));
    expect(ended).toMatchObject({ kind: "a4", status: "failed", lastError: "switched" });
    expect(answer.body).toMatchObject({
      id: rows[1]!.id,
      medium: "receipt",
      designation: "original",
      status: "queued",
    });
  });

  it("resends the sale's existing receipt original rather than adding nothing", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const original = await receiptOriginal(v, saleId, { status: "failed", attempts: 5 });
    const a4 = (await printInvoice(v, orderId)).body!.id as string;
    const answer = await toReceipt(v, orderId, a4);
    expect(answer.status).toBe(200);
    const jobs = await jobsOf(saleId);
    expect(jobs).toEqual([
      expect.objectContaining({ id: original, status: "failed" }),
      expect.objectContaining({ resendOf: original, status: "queued", receiptCopy: false }),
    ]);
    const rows = await deliveryRows(saleId);
    expect(rows.map((row) => [row.medium, row.designation, row.status, row.failureCode])).toEqual([
      ["a4", "original", "failed", "switched"],
      ["receipt", "original", "queued", null],
    ]);
    expect(rows[1]).toMatchObject({ printJobId: jobs[1]!.id, generation: 2 });
  });

  it("switches once when two tills race, and the other is refused", async () => {
    const v = await venue();
    const { orderId, saleId, a4 } = await queuedA4(v);
    const other = await till(v);
    let inFlight = 0;
    let mostInFlight = 0;
    const tracked = async (cookie: string) => {
      inFlight += 1;
      mostInFlight = Math.max(mostInFlight, inFlight);
      try {
        return await toReceipt(v, orderId, a4, randomUUID(), cookie);
      } finally {
        inFlight -= 1;
      }
    };
    const answers = await Promise.all([tracked(v.cookie), tracked(other)]);
    expect(mostInFlight).toBe(2);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect(answers.find((answer) => answer.status === 200)!.body).toMatchObject({
      medium: "receipt",
      designation: "original",
      status: "queued",
    });
    expect(answers.find((answer) => answer.status === 409)).toEqual(
      refusal(409, "invoice_delivery.active"),
    );
    const rows = await deliveryRows(saleId);
    expect(rows.map((row) => [row.medium, row.status, row.failureCode])).toEqual([
      ["a4", "failed", "switched"],
      ["receipt", "queued", null],
    ]);
    expect((await jobsOf(saleId)).map((job) => job.status)).toEqual(["queued"]);
  });

  it("refuses a switch whose request key already asked for A4, changing nothing", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const key = randomUUID();
    const a4 = (await printInvoice(v, orderId, key)).body!.id as string;
    const rows = await deliveryRows(saleId);
    expect(await toReceipt(v, orderId, a4, key)).toEqual({
      status: 409,
      body: { error: { code: "submission.id_reused", params: { submissionId: key } } },
    });
    expect(await deliveryRows(saleId)).toEqual(rows);
    expect(rows[0]).toMatchObject({ id: a4, status: "queued" });
    expect(await jobsOf(saleId)).toEqual([]);
  });

  it("refuses a switch key from a direct receipt print", async () => {
    const v = await venue();
    const { orderId } = await invoice(v);
    const key = randomUUID();
    const direct = await printInvoice(v, orderId, key, v.cookie, await invoiceReceiptPrinter());
    expect(direct.status).toBe(200);
    expect(await toReceipt(v, orderId, direct.body!.id as string, key)).toEqual(
      refusal(409, "submission.id_reused"),
    );
  });

  it("refuses a switch key used for another delivery", async () => {
    const v = await venue();
    const { orderId, a4 } = await queuedA4(v);
    const key = randomUUID();
    const first = await toReceipt(v, orderId, a4, key);
    expect(first.status).toBe(200);
    expect(await toReceipt(v, orderId, first.body!.id as string, key)).toEqual(
      refusal(409, "submission.id_reused"),
    );
  });

  it("answers a replayed switch with the same receipt, queueing nothing more", async () => {
    const v = await venue();
    const { orderId, saleId, a4 } = await queuedA4(v);
    const key = randomUUID();
    const first = await toReceipt(v, orderId, a4, key);
    const jobs = await jobsOf(saleId);
    const again = await toReceipt(v, orderId, a4, key);
    expect(again).toEqual(first);
    expect(await jobsOf(saleId)).toEqual(jobs);
    expect(await deliveryRows(saleId)).toHaveLength(2);
  });

  it("refuses once an agent has claimed the A4, leaving both attempts as they were", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    await receiptOriginal(v, saleId, { status: "failed", attempts: 5 });
    const a4 = (await printInvoice(v, orderId)).body!.id as string;
    await agentClaims(v);
    const rows = await deliveryRows(saleId);
    const jobs = await jobsOf(saleId);
    expect(await toReceipt(v, orderId, a4)).toEqual(refusal(409, "invoice_delivery.active"));
    expect(await deliveryRows(saleId)).toEqual(rows);
    expect(await jobsOf(saleId)).toEqual(jobs);
    expect(rows[0]).toMatchObject({ status: "sending" });
  });

  it("refuses Print on A4 and paper instead while the printer holds the A4, changing nothing", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    await receiptOriginal(v, saleId, { status: "failed", attempts: 5 });
    const a4 = (await printInvoice(v, orderId)).body!.id as string;
    const job = await agentClaims(v);
    expect(
      await withTransaction(suite.db, (tx) => renewInvoicePagePrint(tx, job.claim, "paper_out")),
    ).toBe("renewed");
    expect((await readStatus(v, orderId)).body).toMatchObject({
      current: { id: a4, status: "sending", printerHold: "paper_out" },
      actions: { retryOriginal: null, print: null, receiptInstead: null },
    });
    const rows = await deliveryRows(saleId);
    const jobs = await jobsOf(saleId);

    expect(await printInvoice(v, orderId)).toEqual(refusal(409, "invoice_delivery.active"));
    expect(await toReceipt(v, orderId, a4)).toEqual(refusal(409, "invoice_delivery.active"));

    expect(await deliveryRows(saleId)).toEqual(rows);
    expect(await jobsOf(saleId)).toEqual(jobs);
  });

  it("refuses a waiting A4 row that records a claim, leaving it waiting", async () => {
    const v = await venue();
    const { orderId, saleId, a4 } = await queuedA4(v);
    const [delivery] = await deliveryRows(saleId);
    await suite.db
      .update(printJobs)
      .set({ claimedAt: new Date().toISOString() })
      .where(eq(printJobs.id, delivery!.printJobId!));
    const rows = await deliveryRows(saleId);
    expect(await toReceipt(v, orderId, a4)).toEqual(refusal(409, "invoice_delivery.active"));
    expect(await deliveryRows(saleId)).toEqual(rows);
    expect(await jobsOf(saleId)).toEqual([]);
  });

  it("refuses when the till has no receipt printer, leaving the A4 waiting", async () => {
    const v = await venue();
    const { orderId, saleId, a4 } = await queuedA4(v);
    const printerless = await till(v, NO_DRAWER, null);
    const rows = await deliveryRows(saleId);
    expect(await toReceipt(v, orderId, a4, randomUUID(), printerless)).toEqual(
      refusal(409, "invoice_delivery.receipt_unavailable"),
    );
    expect(await deliveryRows(saleId)).toEqual(rows);
    expect(rows[0]).toMatchObject({ status: "queued" });
    expect(await jobsOf(saleId)).toEqual([]);
  });

  it("refuses an attempt this sale does not have", async () => {
    const v = await venue();
    const { orderId } = await queuedA4(v);
    const other = await queuedA4(v);
    for (const id of [randomUUID(), other.a4, "invalid"]) {
      expect(await toReceipt(v, orderId, id)).toEqual(refusal(404, "invoice_delivery.not_found"));
    }
    expect(await jobsOf(other.saleId)).toEqual([]);
  });

  it("refuses a simplified invoice", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v, false);
    expect(await toReceipt(v, orderId, randomUUID())).toEqual(
      refusal(409, "invoice_delivery.full_invoice_required"),
    );
    expect(await jobsOf(saleId)).toEqual([]);
  });

  it("refuses a waiting A4 duplicate, which a reprint covers", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    await receiptOriginal(v, saleId, { status: "done", attempts: 1 });
    const a4 = (await printInvoice(v, orderId)).body!.id as string;
    const jobs = await jobsOf(saleId);
    expect(await toReceipt(v, orderId, a4)).toEqual(refusal(409, "invoice_delivery.active"));
    expect(await jobsOf(saleId)).toEqual(jobs);
    expect((await deliveryRows(saleId))[0]).toMatchObject({ status: "queued" });
  });

  it("refuses an A4 attempt that has ended", async () => {
    const v = await venue();
    const { orderId, saleId, a4 } = await queuedA4(v);
    const job = await agentClaims(v);
    await withTransaction(suite.db, (tx) =>
      reportInvoicePagePrint(tx, job.claim, { status: "failed", failureCode: "printer_refused" }),
    );
    expect(await toReceipt(v, orderId, a4)).toEqual(refusal(409, "invoice_delivery.active"));
    expect(await jobsOf(saleId)).toEqual([]);
  });

  it("refuses when the sale's receipt original cannot be resent, leaving the A4 waiting", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const original = await receiptOriginal(v, saleId, { status: "failed", attempts: 5 });
    const a4 = (await printInvoice(v, orderId)).body!.id as string;
    await suite.db
      .update(printers)
      .set({ active: false, deletedAt: new Date().toISOString() })
      .where(eq(printers.id, v.receiptPrinterId));
    expect(await toReceipt(v, orderId, a4)).toEqual({
      status: 409,
      body: { error: { code: "print_job.not_resendable", params: { id: original } } },
    });
    expect((await deliveryRows(saleId))[0]).toMatchObject({ id: a4, status: "queued" });
    expect(await jobsOf(saleId)).toHaveLength(1);
  });
});

const CUSTOMER_EMAIL = "private.customer@example.test";

const emailIt = (
  v: Venue,
  orderId: string,
  recipient: unknown = CUSTOMER_EMAIL,
  requestKey: string = randomUUID(),
  cookie?: string,
) =>
  send(
    v,
    "POST",
    `/api/sales/${orderId}/deliveries`,
    { medium: "email", recipient, requestKey },
    cookie,
  );

const retry = (
  v: Venue,
  orderId: string,
  deliveryId: string,
  requestKey: string = randomUUID(),
  cookie?: string,
) =>
  send(v, "POST", `/api/sales/${orderId}/deliveries/${deliveryId}/retry`, { requestKey }, cookie);

/** One pass of the mail job, the mail transport answering `outcome` (or throwing). */
async function emailWorkerPass(outcome: "sent" | "failed" | "throws") {
  return runMailPass({
    db: suite.db,
    owners: [
      invoiceMail({
        db: suite.db,
        readDocument: async () => ({}) as ReceiptDocumentInput,
        render: async () => ({ subject: "Invoice", text: "Invoice attached" }),
      }),
    ],
    now: () => new Date(),
    isPrimary: () => true,
    signal: new AbortController().signal,
    resolveDelivery: async () => ({
      mode: "smtp",
      smtp: { url: "smtp://mail.example.test", from: "sender@example.test" },
    }),
    log: () => {},
    send: () =>
      outcome === "throws"
        ? Promise.reject(new Error("connection reset"))
        : Promise.resolve(
            outcome === "sent"
              ? { status: "sent" as const }
              : {
                  status: "rejected" as const,
                  reason: "email.test_refused" as const,
                  serverRefused: true,
                },
          ),
  });
}

/** An email original to the customer, ended `status` by the mail job. */
async function endedEmail(v: Venue, orderId: string, status: "failed" | "unknown" | "sent") {
  const queued = await emailIt(v, orderId);
  expect(queued.status).toBe(200);
  const id = queued.body!.id as string;
  if (status === "failed") {
    // The worker queues automatic retries until its fifth attempt; this one is the fifth.
    await suite.db
      .update(outgoingMail)
      .set({ params: { attempt: 5 } })
      .where(eq(outgoingMail.dedupeKey, `invoice:${id}`));
  }
  await emailWorkerPass(status === "unknown" ? "throws" : status);
  const [row] = await suite.db.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.id, id));
  expect(row).toMatchObject({ status });
  return id;
}

describe("POST /api/sales/:id/deliveries (email)", () => {
  it("queues an email original to the address for the signed-in staff member, answering no address", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const answer = await emailIt(v, orderId, `  ${CUSTOMER_EMAIL} `);
    expect(answer.status).toBe(200);
    const [row, ...more] = await deliveryRows(saleId);
    expect(more).toEqual([]);
    expect(row).toMatchObject({
      medium: "email",
      designation: "original",
      status: "queued",
      recipient: CUSTOMER_EMAIL,
      personId: v.staffId,
      generation: 1,
    });
    expect(answer.body).toEqual({
      id: row!.id,
      medium: "email",
      designation: "original",
      status: "queued",
      failureCode: null,
      requestedAt: row!.createdAt,
      at: row!.createdAt,
      personId: v.staffId,
      printerHold: null,
      lateSuccess: false,
    });
  });

  it.each([
    ["no address", {}],
    ["an empty address", { recipient: "" }],
    ["a malformed address", { recipient: "customer@" }],
    ["a number", { recipient: 7 }],
  ])("refuses %s as an invalid request, writing nothing", async (_what, recipient) => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const body = { medium: "email", requestKey: randomUUID(), ...recipient };
    expect(await send(v, "POST", `/api/sales/${orderId}/deliveries`, body)).toEqual({
      status: 400,
      body: { error: { code: "management.request_invalid", params: { field: "recipient" } } },
    });
    expect(await deliveryRows(saleId)).toEqual([]);
  });

  it("refuses when no mail server is set up, or the sale's department has no contact, writing nothing", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    v.email.transport = false;
    expect(await emailIt(v, orderId)).toEqual(refusal(409, "invoice_delivery.email_unavailable"));
    expect(v.logged).toContainEqual([
      "warn",
      "http.request",
      expect.objectContaining({
        routePath: `/api/sales/${orderId}/deliveries`,
        status: 409,
        errorCode: "invoice_delivery.email_unavailable",
      }),
    ]);
    v.email.transport = true;
    await suite.db.update(departments).set({
      receiptText: null,
      receiptLogoImageId: null,
      receiptLogoRasters: null,
      receiptUpdatedAt: null,
    });
    expect(await emailIt(v, orderId)).toEqual(refusal(409, "invoice_delivery.email_unavailable"));
    expect(await deliveryRows(saleId)).toEqual([]);
  });

  it("answers a replayed request key with the same attempt, and refuses one reused for another address or medium", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const key = randomUUID();
    const first = await emailIt(v, orderId, CUSTOMER_EMAIL, key);
    expect(first.status).toBe(200);
    // Mail turned off since: the replay still answers the attempt it made.
    v.email.transport = false;
    expect(await emailIt(v, orderId, CUSTOMER_EMAIL, key)).toEqual(first);
    const rows = await deliveryRows(saleId);
    expect(rows).toHaveLength(1);
    const reused = {
      status: 409,
      body: { error: { code: "submission.id_reused", params: { submissionId: key } } },
    };
    expect(await emailIt(v, orderId, "other@example.test", key)).toEqual(reused);
    expect(await printInvoice(v, orderId, key)).toEqual(reused);
    expect(await deliveryRows(saleId)).toEqual(rows);
  });

  it("gives one attempt to two tills racing", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const other = await till(v);
    const answers = await Promise.all([
      emailIt(v, orderId),
      emailIt(v, orderId, "other@example.test", randomUUID(), other),
    ]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect(answers.find((answer) => answer.status === 409)).toEqual(
      refusal(409, "invoice_delivery.active"),
    );
    expect(await deliveryRows(saleId)).toHaveLength(1);
  });

  it("refuses an active attempt and emails a simplified receipt", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    await printInvoice(v, orderId);
    const before = await deliveryRows(saleId);
    expect(await emailIt(v, orderId)).toEqual(refusal(409, "invoice_delivery.active"));
    expect(await deliveryRows(saleId)).toEqual(before);
    const simplified = await invoice(v, false);
    expect(
      (await send(v, "GET", `/api/sales/${simplified.orderId}/deliveries?medium=email`)).body,
    ).toMatchObject({
      current: null,
      actions: { email: { designation: "original" }, print: null },
    });
    const key = randomUUID();
    const accepted = await emailIt(v, simplified.orderId, CUSTOMER_EMAIL, key);
    expect(accepted).toMatchObject({
      status: 200,
      body: { medium: "email", status: "queued", designation: "original" },
    });
    expect(await emailIt(v, simplified.orderId, CUSTOMER_EMAIL, key)).toEqual(accepted);
    expect(await deliveryRows(simplified.saleId)).toEqual([
      expect.objectContaining({ recipient: CUSTOMER_EMAIL, personId: v.staffId }),
    ]);
    expect((await readStatus(v, simplified.orderId)).body).toBeNull();
    const simplifiedStatus = await send(
      v,
      "GET",
      `/api/sales/${simplified.orderId}/deliveries?medium=email`,
    );
    expect(simplifiedStatus.body).toMatchObject({
      current: accepted.body,
      actions: { email: null },
    });
    expect(JSON.stringify(simplifiedStatus.body)).not.toContain(CUSTOMER_EMAIL);
    expect(await jobsOf(simplified.saleId)).toEqual([]);
    expect(await emailWorkerPass("throws")).toMatchObject({ processed: true });
    expect(await retry(v, simplified.orderId, accepted.body!.id as string)).toMatchObject({
      status: 200,
      body: { designation: "original", status: "queued", medium: "email" },
    });
    expect((await deliveryRows(simplified.saleId)).map((row) => row.recipient)).toEqual([
      CUSTOMER_EMAIL,
      CUSTOMER_EMAIL,
    ]);
  });

  it.each(["queued", "sending", "sent"] as const)(
    "does not resend a failed simplified-paper original beside an email that is %s",
    async (status) => {
      const v = await venue();
      const { orderId, saleId } = await invoice(v, false);
      await receiptOriginal(v, saleId, { status: "failed", attempts: MAX_DELIVERY_ATTEMPTS });
      expect((await emailIt(v, orderId)).status).toBe(200);
      if (status === "sending")
        await suite.db
          .update(invoiceDeliveries)
          .set({ status })
          .where(eq(invoiceDeliveries.saleId, saleId));
      if (status === "sent")
        expect(await emailWorkerPass("sent")).toMatchObject({ processed: true });
      const jobs = await jobsOf(saleId);
      expect(await send(v, "POST", `/api/sales/${orderId}/receipt/retry`, {})).toEqual(
        refusal(409, "print_job.not_resendable"),
      );
      expect(await jobsOf(saleId)).toEqual(jobs);
    },
  );

  it("emails a duplicate once the email original was sent, and once a paper original printed", async () => {
    const v = await venue();
    const { orderId } = await invoice(v);
    await endedEmail(v, orderId, "sent");
    expect((await emailIt(v, orderId)).body).toMatchObject({
      designation: "duplicate",
      status: "queued",
    });
    const paper = await invoice(v);
    await receiptOriginal(v, paper.saleId, { status: "done", attempts: 1 });
    expect((await emailIt(v, paper.orderId)).body).toMatchObject({ designation: "duplicate" });
  });

  it("offers email in the status only while mail can be sent", async () => {
    const v = await venue();
    const { orderId } = await invoice(v);
    expect((await readStatus(v, orderId)).body).toMatchObject({
      actions: { email: { designation: "original" } },
    });
    v.email.transport = false;
    expect((await readStatus(v, orderId)).body).toMatchObject({ actions: { email: null } });
    v.email.transport = new Error("credentials unreadable");
    const failing = await readStatus(v, orderId);
    expect(failing.status).toBe(200);
    expect(failing.body).toMatchObject({ actions: { email: null } });
    v.email.transport = true;
    await suite.db.update(departments).set({
      receiptText: null,
      receiptLogoImageId: null,
      receiptLogoRasters: null,
      receiptUpdatedAt: null,
    });
    expect((await readStatus(v, orderId)).body).toMatchObject({ actions: { email: null } });
  });

  it("keeps the customer's address out of writes, reads without device proof and log lines", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const key = randomUUID();
    const sessionOnly = v.cookie.split(";")[0]!;
    const answers = [
      await emailIt(v, orderId, CUSTOMER_EMAIL, key),
      await emailIt(v, orderId, CUSTOMER_EMAIL, key),
      await emailIt(v, orderId, "other@example.test", key),
      await emailIt(v, orderId),
      await readStatus(v, orderId, sessionOnly),
    ];
    await emailWorkerPass("throws");
    v.email.transport = new Error("credentials unreadable");
    answers.push(await readStatus(v, orderId, sessionOnly));
    // A request does not hide a failed check, as staging an email choice does not.
    answers.push(await retry(v, orderId, answers[0]!.body!.id as string));
    v.email.transport = true;
    const unknownId = answers[0]!.body!.id as string;
    answers.push(await retry(v, orderId, unknownId));
    answers.push(await readStatus(v, orderId, sessionOnly));
    expect(answers.map((answer) => answer.status)).toEqual([
      200, 200, 409, 409, 200, 200, 500, 200, 200,
    ]);
    const responses = JSON.stringify(answers);
    const logs = JSON.stringify(v.logged);
    // Controls: each haystack holds what it should, and the address is in the stored rows.
    expect(responses).toContain(unknownId);
    expect(logs).toContain("invoice_delivery.email_check_failed");
    expect(JSON.stringify(await deliveryRows(saleId))).toContain(CUSTOMER_EMAIL);
    expect(responses).not.toContain("private.customer");
    expect(responses).not.toContain("other@");
    expect(logs).not.toContain("private.customer");
    expect(logs).not.toContain("other@");
  });
});

describe("a receipt original that failed before an email original was sent", () => {
  it("reads as resendable on its own, and is refused a resend once the email completed the original", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const original = await receiptOriginal(v, saleId, { status: "failed", attempts: 5 });
    await endedEmail(v, orderId, "sent");

    expect((await send(v, "GET", `/api/sales/${orderId}/receipt`)).body).toMatchObject({
      status: "failed",
      canRetry: true,
    });
    expect((await send(v, "GET", `/api/sales/${orderId}/deliveries`)).body).toMatchObject({
      originalCompleted: true,
      actions: { retryOriginal: null },
    });
    const jobs = await jobsOf(saleId);
    expect(await send(v, "POST", `/api/sales/${orderId}/receipt/retry`)).toEqual({
      status: 409,
      body: { error: { code: "print_job.not_resendable", params: { id: original } } },
    });
    expect(await jobsOf(saleId)).toEqual(jobs);
  });

  it("is refused a resend while the email original is still queued", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const original = await receiptOriginal(v, saleId, { status: "failed", attempts: 5 });
    expect((await emailIt(v, orderId)).status).toBe(200);

    expect((await send(v, "GET", `/api/sales/${orderId}/receipt`)).body).toMatchObject({
      status: "failed",
      canRetry: true,
    });
    expect((await send(v, "GET", `/api/sales/${orderId}/deliveries`)).body).toMatchObject({
      current: { medium: "email", status: "queued" },
      originalCompleted: false,
    });
    const jobs = await jobsOf(saleId);
    expect(await send(v, "POST", `/api/sales/${orderId}/receipt/retry`)).toEqual({
      status: 409,
      body: { error: { code: "print_job.not_resendable", params: { id: original } } },
    });
    expect(await jobsOf(saleId)).toEqual(jobs);
  });
});

describe("a receipt whose first print waits", () => {
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

  /** Its first try failed as `reason`, and it is still tried again. */
  const failedAs = (reason: PrintSendFailureCode) => () => ({
    createdAt: ago(120_000),
    status: "failed" as const,
    attempts: 1,
    claimedAt: ago(90_000),
    lastDeliveryFailure: reason,
    lastDeliveryFailureAt: ago(90_000),
  });

  /** A bill's receipt whose original print waits on a network printer of its own. */
  async function waitingReceipt(set: () => Partial<typeof printJobs.$inferInsert>, active = true) {
    const v = await venue();
    const printer = await withTransaction(suite.db, (tx) =>
      createPrinter(tx, { name: "Bar", transport: "network_tcp", host: "192.0.2.30", port: 9100 }),
    );
    const { orderId, saleId } = await invoice(v, false);
    const switchTo = (on: boolean) =>
      suite.db.update(printers).set({ active: on }).where(eq(printers.id, printer.id));
    await receiptOriginal({ ...v, receiptPrinterId: printer.id }, saleId, set());
    await switchTo(active);
    const read = async () =>
      (await send(v, "GET", `/api/sales/${orderId}/deliveries?medium=email`)).body!;
    const claim = () => claimJobs(suite, v.agentId, printer.id);
    return { v, printerId: printer.id, orderId, saleId, switchTo, read, claim };
  }

  it.each([
    ["at a switched-off printer", () => ({}), false],
    ["at a printer it was never handed to", () => ({ createdAt: ago(120_000) }), true],
    ["at a printer with no power", failedAs("print_job.could_not_connect"), true],
    ["at a printer that refuses to connect", failedAs("print_job.connection_refused"), true],
    ["at a printer that stopped halfway", failedAs("print_job.stopped_answering"), true],
    ["after failing for an unknown reason", failedAs("print_job.delivery_failed"), true],
  ])(
    "emails a bill's receipt waiting %s, and the printer prints nothing once back on",
    async (_, set, active) => {
      const { v, orderId, saleId, switchTo, read, claim } = await waitingReceipt(set, active);
      v.email.transport = false;
      expect(await read()).toMatchObject({ undelivered: true, actions: { email: null } });
      v.email.transport = true;
      expect(await read()).toMatchObject({
        undelivered: true,
        actions: { email: { designation: "original" } },
      });

      expect(await emailIt(v, orderId)).toMatchObject({
        status: 200,
        body: { medium: "email", designation: "original", status: "queued" },
      });
      expect(await jobsOf(saleId)).toEqual([
        expect.objectContaining({ status: "failed", lastError: "print_job.moved" }),
      ]);
      await switchTo(true);
      expect(await claim()).toEqual([]);
      const after = await read();
      expect(after).toMatchObject({ actions: { email: null } });
      expect(after).not.toHaveProperty("undelivered");
      expect(await emailIt(v, orderId)).toEqual(refusal(409, "invoice_delivery.active"));
    },
  );

  it.each<[string, () => Partial<typeof printJobs.$inferInsert>]>([
    ["was queued seconds ago", () => ({ createdAt: ago(5_000) })],
    ["was handed out before", () => ({ createdAt: ago(120_000), claimedAt: ago(90_000) })],
    [
      "failed once and is tried again",
      () => ({ createdAt: ago(120_000), status: "failed", attempts: 1 }),
    ],
    [
      "was queued seconds ago and could not connect",
      () => ({ ...failedAs("print_job.could_not_connect")(), createdAt: ago(5_000) }),
    ],
  ])("neither offers nor accepts the email of one whose print %s", async (_, set) => {
    const { v, orderId, saleId, read } = await waitingReceipt(set);
    const status = await read();
    expect(status).toMatchObject({ actions: { email: null } });
    expect(status).not.toHaveProperty("undelivered");
    const jobs = await jobsOf(saleId);

    expect(await emailIt(v, orderId)).toEqual(refusal(409, "invoice_delivery.active"));
    expect(await jobsOf(saleId)).toEqual(jobs);
  });

  it.each([
    ["never handed out", () => ({ createdAt: ago(120_000) })],
    ["that could not connect", failedAs("print_job.could_not_connect")],
  ])(
    "refuses the email, leaving a print %s alone, when an agent takes it after the offer was read",
    async (_, set) => {
      const { v, orderId, saleId, read, claim } = await waitingReceipt(set);
      expect(await read()).toMatchObject({ actions: { email: { designation: "original" } } });
      expect(await claim()).toHaveLength(1);
      const jobs = await jobsOf(saleId);
      expect(jobs).toEqual([expect.objectContaining({ status: "printing" })]);
      expect(await read()).not.toHaveProperty("undelivered");

      expect(await emailIt(v, orderId)).toEqual(refusal(409, "invoice_delivery.active"));
      expect(await jobsOf(saleId)).toEqual(jobs);
      expect(await deliveryRows(saleId)).toEqual([]);
    },
  );

  it.each([
    ["the try before could not connect either", "print_job.could_not_connect"],
    ["the try before stopped halfway", "print_job.stopped_answering"],
    ["an agent took it before and never reported", undefined],
  ] as const)("offers the email of one that could not connect: %s", async (_, first) => {
    const { v, printerId, read, claim } = await waitingReceipt(() => ({
      createdAt: ago(300_000),
    }));
    const fails = (error: string) =>
      printNextJob(suite, v.agentId, printerId, () => ({ status: "failed", error }));
    if (first) await fails(first);
    else expect(await claim()).toHaveLength(1);
    await suite.db.update(printJobs).set({ claimedAt: ago(90_000), nextAttemptAt: null });
    await fails("print_job.could_not_connect");
    expect(await read()).toMatchObject({
      undelivered: true,
      actions: { email: { designation: "original" } },
    });
  });

  it("leaves a copy waiting at a switched-off printer when the receipt is emailed", async () => {
    const { v, printerId, orderId, saleId, switchTo } = await waitingReceipt(() => ({}));
    const copy = await withTransaction(suite.db, (tx) =>
      enqueuePrintJob(tx, printerId, new Uint8Array([27, 64]), null, { saleId, receiptCopy: true }),
    );
    await switchTo(false);
    expect((await emailIt(v, orderId)).status).toBe(200);
    expect(await jobsOf(saleId)).toEqual([
      expect.objectContaining({ status: "failed", receiptCopy: false }),
      expect.objectContaining({ id: copy.jobId, status: "queued" }),
    ]);
  });

  it("says a receipt recorded as not delivered is undelivered until its email is asked for", async () => {
    const v = await venue();
    const record = (saleId: string) =>
      withTransaction(suite.db, (tx) => recordReceiptUndelivered(tx, saleId, null));
    const { orderId, saleId } = await invoice(v, false);
    const read = async () =>
      (await send(v, "GET", `/api/sales/${orderId}/deliveries?medium=email`)).body;
    expect(await read()).not.toHaveProperty("undelivered");
    await record(saleId);
    expect(await read()).toMatchObject({ undelivered: true });
    expect((await emailIt(v, orderId)).status).toBe(200);
    expect(await read()).not.toHaveProperty("undelivered");
    await emailWorkerPass("throws");
    expect(await read()).toMatchObject({ current: { status: "unknown" } });
    expect(await read()).not.toHaveProperty("undelivered");

    const full = await invoice(v);
    await record(full.saleId);
    expect((await readStatus(v, full.orderId)).body).not.toHaveProperty("undelivered");
  });
});

describe("POST /api/sales/:id/deliveries/:deliveryId/retry (email again)", () => {
  it.each(["", "?medium=email"])(
    "is offered, as an email is, only on a till that prints receipts or takes payments or orders (deliveries%s)",
    async (query) => {
      const v = await venue();
      const { orderId } = await invoice(v);
      await endedEmail(v, orderId, "failed");
      const offered = async (capabilities: readonly string[]) => {
        const path = `/api/sales/${orderId}/deliveries${query}`;
        return (await send(v, "GET", path, undefined, await till(v, capabilities))).body!.actions;
      };

      expect(await offered(NO_EMAIL)).toMatchObject({ email: null, retryOriginal: null });
      for (const action of ["print-receipt", "take-orders"])
        expect(await offered([action]), action).toMatchObject({
          email: { designation: "original" },
          retryOriginal: { medium: "email" },
        });
    },
  );

  it("requires a session and a device that prints receipts or takes payments or orders, writing nothing", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const failed = await endedEmail(v, orderId, "failed");
    const before = await deliveryRows(saleId);
    const denied = await v.app.request(`/api/sales/${orderId}/deliveries/${failed}/retry`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestKey: randomUUID() }),
    });
    expect(denied.status).toBe(401);
    const restricted = await till(v, NO_EMAIL);
    expect(await retry(v, orderId, failed, randomUUID(), restricted)).toEqual({
      status: 403,
      body: {
        error: { code: "device.forbidden_action", params: { action: "invoice_delivery_retry" } },
      },
    });
    expect(await retry(v, orderId, failed, "again")).toEqual({
      status: 400,
      body: { error: { code: "management.request_invalid", params: { field: "requestKey" } } },
    });
    expect(await deliveryRows(saleId)).toEqual(before);
  });

  it.each(["failed", "unknown"] as const)(
    "emails the same address again as the original after one that %s",
    async (status) => {
      const v = await venue();
      const { orderId, saleId } = await invoice(v);
      const ended = await endedEmail(v, orderId, status);
      const other = await till(v);
      const key = randomUUID();
      const answer = await retry(v, orderId, ended, key, other);
      expect(answer.status).toBe(200);
      const rows = await deliveryRows(saleId);
      expect(rows.map((row) => [row.id, row.status])).toEqual([
        [ended, status],
        [answer.body!.id, "queued"],
      ]);
      expect(rows[1]).toMatchObject({
        medium: "email",
        designation: "original",
        recipient: CUSTOMER_EMAIL,
        requestKey: key,
        personId: v.staffId,
        generation: 2,
      });
      expect(await readMail(suite.db, `invoice:${rows[1]!.id}`)).toMatchObject({
        attempts: 0,
        params: { attempt: 1 },
      });
      expect(answer.body).toMatchObject({
        medium: "email",
        designation: "original",
        status: "queued",
      });
      expect(JSON.stringify(answer.body)).not.toContain(CUSTOMER_EMAIL);
    },
  );

  it("answers a replayed retry with the same attempt, and gives one retry to two tills racing", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const failed = await endedEmail(v, orderId, "failed");
    const other = await till(v);
    const key = randomUUID();
    const answers = await Promise.all([
      retry(v, orderId, failed, key),
      retry(v, orderId, failed, randomUUID(), other),
    ]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect(answers.find((answer) => answer.status === 409)).toEqual(
      refusal(409, "invoice_delivery.active"),
    );
    const rows = await deliveryRows(saleId);
    expect(rows).toHaveLength(2);
    expect(await retry(v, orderId, failed, rows[1]!.requestKey)).toEqual(
      answers.find((answer) => answer.status === 200),
    );
    expect(await deliveryRows(saleId)).toEqual(rows);
  });

  it("answers a replayed email and a replayed retry with their attempts while the mail settings cannot be read", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const emailKey = randomUUID();
    const emailed = await emailIt(v, orderId, CUSTOMER_EMAIL, emailKey);
    expect(emailed.status).toBe(200);
    await emailWorkerPass("throws");
    const retryKey = randomUUID();
    const retried = await retry(v, orderId, emailed.body!.id as string, retryKey);
    expect(retried.status).toBe(200);
    const rows = await deliveryRows(saleId);
    v.email.transport = new Error("sealed mail settings cannot be opened");
    expect(await emailIt(v, orderId, CUSTOMER_EMAIL, emailKey)).toMatchObject({
      status: 200,
      body: { id: emailed.body!.id },
    });
    expect(await retry(v, orderId, emailed.body!.id as string, retryKey)).toMatchObject({
      status: 200,
      body: { id: retried.body!.id },
    });
    expect(await deliveryRows(saleId)).toEqual(rows);
  });

  it("refuses a retry whose request key already emailed the invoice, changing nothing", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const failed = await endedEmail(v, orderId, "failed");
    const key = randomUUID();
    // The same address as the failed email: only the action tells the two requests apart.
    expect((await emailIt(v, orderId, CUSTOMER_EMAIL, key)).status).toBe(200);
    const rows = await deliveryRows(saleId);
    const reused = {
      status: 409,
      body: { error: { code: "submission.id_reused", params: { submissionId: key } } },
    };
    for (const id of [failed, "not-a-delivery"]) {
      expect(await retry(v, orderId, id, key)).toEqual(reused);
    }
    expect(await deliveryRows(saleId)).toEqual(rows);
  });

  it("refuses an email request, or a retry of another attempt, whose key already retried, changing nothing", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const failed = await endedEmail(v, orderId, "failed");
    const key = randomUUID();
    const retried = await retry(v, orderId, failed, key);
    expect(retried.status).toBe(200);
    await suite.db
      .update(outgoingMail)
      .set({ params: { attempt: 5 } })
      .where(eq(outgoingMail.dedupeKey, `invoice:${retried.body!.id}`));
    await emailWorkerPass("failed");
    const rows = await deliveryRows(saleId);
    expect(rows.map((row) => row.status)).toEqual(["failed", "failed"]);
    const reused = {
      status: 409,
      body: { error: { code: "submission.id_reused", params: { submissionId: key } } },
    };
    expect(await emailIt(v, orderId, CUSTOMER_EMAIL, key)).toEqual(reused);
    expect(await retry(v, orderId, rows[1]!.id, key)).toEqual(reused);
    expect(await deliveryRows(saleId)).toEqual(rows);
    // The same retry again still answers its attempt.
    expect(await retry(v, orderId, failed, key)).toEqual({
      status: 200,
      body: {
        ...retried.body,
        status: "failed",
        failureCode: "transport_failed",
        at: expect.any(String),
      },
    });
  });

  it("refuses an attempt that is not an ended email the customer may still be waiting for", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const queued = (await emailIt(v, orderId)).body!.id as string;
    expect(await retry(v, orderId, queued)).toEqual(refusal(409, "invoice_delivery.active"));
    await emailWorkerPass("sent");
    // Sent: the original has reached the customer.
    expect(await retry(v, orderId, queued)).toEqual(refusal(409, "invoice_delivery.active"));
    const a4Sale = await invoice(v);
    const a4 = (await printInvoice(v, a4Sale.orderId)).body!.id as string;
    const job = await agentClaims(v);
    await withTransaction(suite.db, (tx) =>
      reportInvoicePagePrint(tx, job.claim, { status: "failed", failureCode: "printer_refused" }),
    );
    expect(await retry(v, a4Sale.orderId, a4)).toEqual(refusal(409, "invoice_delivery.active"));
    for (const id of [randomUUID(), a4, "invalid"]) {
      expect(await retry(v, orderId, id)).toEqual(refusal(404, "invoice_delivery.not_found"));
    }
    expect(await deliveryRows(saleId)).toHaveLength(1);
    expect(await deliveryRows(a4Sale.saleId)).toHaveLength(1);
    const simplified = await invoice(v, false);
    expect(await retry(v, simplified.orderId, randomUUID())).toEqual(
      refusal(404, "invoice_delivery.not_found"),
    );
  });

  it("refuses an older ended email once a newer attempt has ended", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const first = await endedEmail(v, orderId, "failed");
    const retried = await retry(v, orderId, first);
    expect(retried.status).toBe(200);
    await suite.db
      .update(outgoingMail)
      .set({ params: { attempt: 5 } })
      .where(eq(outgoingMail.dedupeKey, `invoice:${retried.body!.id}`));
    await emailWorkerPass("failed");
    const rows = await deliveryRows(saleId);
    expect(rows.map((row) => row.status)).toEqual(["failed", "failed"]);
    expect(await retry(v, orderId, first)).toEqual(refusal(409, "invoice_delivery.active"));
    expect((await retry(v, orderId, rows[1]!.id)).status).toBe(200);
  });

  it("refuses when mail cannot be sent now, writing nothing", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const failed = await endedEmail(v, orderId, "failed");
    const before = await deliveryRows(saleId);
    v.email.transport = false;
    expect(await retry(v, orderId, failed)).toEqual(
      refusal(409, "invoice_delivery.email_unavailable"),
    );
    v.email.transport = true;
    await suite.db.update(departments).set({
      receiptText: null,
      receiptLogoImageId: null,
      receiptLogoRasters: null,
      receiptUpdatedAt: null,
    });
    expect(await retry(v, orderId, failed)).toEqual(
      refusal(409, "invoice_delivery.email_unavailable"),
    );
    expect(await deliveryRows(saleId)).toEqual(before);
  });
});

describe("POST /api/sales/:id/deliveries/:deliveryId/to-receipt (paper instead of email)", () => {
  it("ends a waiting email original as switched and queues a receipt original", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const email = (await emailIt(v, orderId)).body!.id as string;
    const answer = await toReceipt(v, orderId, email);
    expect(answer.status).toBe(200);
    const [job, ...moreJobs] = await jobsOf(saleId);
    expect(moreJobs).toEqual([]);
    expect(job).toMatchObject({
      printerId: v.receiptPrinterId,
      receiptCopy: false,
      status: "queued",
    });
    const rows = await deliveryRows(saleId);
    expect(rows.map((row) => [row.medium, row.designation, row.status, row.failureCode])).toEqual([
      ["email", "original", "failed", "switched"],
      ["receipt", "original", "queued", null],
    ]);
    expect(answer.body).toMatchObject({ id: rows[1]!.id, medium: "receipt" });
    expect(await readMail(suite.db, `invoice:${email}`)).toMatchObject({ status: "cancelled" });
    expect(await emailWorkerPass("sent")).toEqual({ processed: false });
  });

  it("refuses paper instead once the worker is sending the email, as for a claimed A4, changing nothing", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const email = (await emailIt(v, orderId)).body!.id as string;
    await withTransaction(suite.db, (tx) => startInvoiceEmail(tx, email));
    expect((await readStatus(v, orderId)).body).toMatchObject({
      current: { id: email, status: "sending" },
      actions: { receiptInstead: null },
    });
    const rows = await deliveryRows(saleId);
    expect(await toReceipt(v, orderId, email)).toEqual(refusal(409, "invoice_delivery.active"));
    expect(await deliveryRows(saleId)).toEqual(rows);
    expect(rows[0]).toMatchObject({ status: "sending", failureCode: null });
    expect(await jobsOf(saleId)).toEqual([]);
  });

  it("switches once when two tills race for a waiting email", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const email = (await emailIt(v, orderId)).body!.id as string;
    const other = await till(v);
    const answers = await Promise.all([
      toReceipt(v, orderId, email),
      toReceipt(v, orderId, email, randomUUID(), other),
    ]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect(answers.find((answer) => answer.status === 409)).toEqual(
      refusal(409, "invoice_delivery.active"),
    );
    expect((await deliveryRows(saleId)).map((row) => [row.medium, row.status])).toEqual([
      ["email", "failed"],
      ["receipt", "queued"],
    ]);
    expect(await jobsOf(saleId)).toHaveLength(1);
  });

  it("refuses a waiting receipt original, which is already paper", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const email = (await emailIt(v, orderId)).body!.id as string;
    const receipt = (await toReceipt(v, orderId, email)).body!.id as string;
    const rows = await deliveryRows(saleId);
    const jobs = await jobsOf(saleId);
    expect(await toReceipt(v, orderId, receipt)).toEqual(refusal(409, "invoice_delivery.active"));
    expect(await deliveryRows(saleId)).toEqual(rows);
    expect(await jobsOf(saleId)).toEqual(jobs);
  });

  it("refuses a waiting receipt original whose job can be resent, changing nothing", async () => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v);
    const email = (await emailIt(v, orderId)).body!.id as string;
    const receipt = (await toReceipt(v, orderId, email)).body!.id as string;
    // Forced: the job ended for good while its row still waits, so only the medium keeps it out.
    await suite.db
      .update(printJobs)
      .set({ status: "failed", attempts: 5 })
      .where(eq(printJobs.saleId, saleId));
    const rows = await deliveryRows(saleId);
    const jobs = await jobsOf(saleId);
    expect(rows[1]).toMatchObject({ id: receipt, status: "queued" });
    expect(await toReceipt(v, orderId, receipt)).toEqual(refusal(409, "invoice_delivery.active"));
    expect(await deliveryRows(saleId)).toEqual(rows);
    expect(await jobsOf(saleId)).toEqual(jobs);
  });

  it("refuses a waiting email duplicate and an email that has ended", async () => {
    const v = await venue();
    const other = await invoice(v);
    const failed = await endedEmail(v, other.orderId, "failed");
    const { orderId, saleId } = await invoice(v);
    await receiptOriginal(v, saleId, { status: "done", attempts: 1 });
    const duplicate = (await emailIt(v, orderId)).body!.id as string;
    expect(await toReceipt(v, orderId, duplicate)).toEqual(refusal(409, "invoice_delivery.active"));
    expect(await toReceipt(v, other.orderId, failed)).toEqual(
      refusal(409, "invoice_delivery.active"),
    );
    expect(await jobsOf(other.saleId)).toEqual([]);
    expect(await jobsOf(saleId)).toHaveLength(1);
  });
});

describe("what each delivery route reads", () => {
  it("reads no sale venue for the status", async () => {
    const v = await venue();
    const { orderId } = await invoice(v);
    const { answer, reads } = await readsDuring(SALE_LOCATION_READ, () => readStatus(v, orderId));
    expect(answer.status).toBe(200);
    expect(reads).toBe(0);
  });

  it("decides an email request without reading a sale venue or printer", async () => {
    const v = await venue();
    const { orderId } = await invoice(v);
    const { answer, statements } = await statementsDuring(() => emailIt(v, orderId));
    expect(answer.status).toBe(200);
    expect(statements.filter(({ sql }) => SALE_LOCATION_READ.test(sql))).toHaveLength(0);
    expect(statements.filter(invoicePrinterRead(v.officeId))).toEqual([]);
    expect(statements.filter(({ sql }) => RECEIPT_ORIGINAL_READ.test(sql))).toEqual([]);
  });

  it("names the A4 printers in two statements to refuse a print while one is busy, and in one when none is set up", async () => {
    const v = await venue();
    const busy = await invoice(v);
    await printInvoice(v, busy.orderId);
    expect(
      await readsDuring(invoicePrinterRead(v.officeId), () => printInvoice(v, busy.orderId)),
    ).toEqual({
      answer: refusal(409, "invoice_delivery.active"),
      reads: 2,
    });
    await suite.db
      .update(deviceProfiles)
      .set({ printerLists: sql`json_remove(${deviceProfiles.printerLists}, '$.invoice')` });
    const none = await invoice(v);
    expect(
      await readsDuring(invoicePrinterRead(v.officeId), () => printInvoice(v, none.orderId)),
    ).toEqual({
      answer: refusal(409, "invoice_delivery.printer_invalid"),
      reads: 1,
    });
  });

  it("reads no sale venue to email again", async () => {
    const v = await venue();
    const { orderId } = await invoice(v);
    const ended = await endedEmail(v, orderId, "failed");
    const { answer, reads } = await readsDuring(SALE_LOCATION_READ, () => retry(v, orderId, ended));
    expect(answer.status).toBe(200);
    expect(reads).toBe(0);
  });

  it.each([
    ["a full invoice's", true],
    ["a simplified invoice's", false],
  ])("reads the receipt original once to show and to retry %s receipt", async (_label, full) => {
    const v = await venue();
    const { orderId, saleId } = await invoice(v, full);
    await receiptOriginal(v, saleId, { status: "failed", attempts: MAX_DELIVERY_ATTEMPTS });
    const shown = await readsDuring(RECEIPT_ORIGINAL_READ, () =>
      send(v, "GET", `/api/sales/${orderId}/receipt`),
    );
    expect(shown).toMatchObject({ answer: { status: 200 }, reads: 1 });
    const retried = await statementsDuring(() =>
      send(v, "POST", `/api/sales/${orderId}/receipt/retry`, {}),
    );
    expect(retried.answer.status).toBe(200);
    expect(retried.statements.filter(({ sql }) => RECEIPT_ORIGINAL_READ.test(sql))).toHaveLength(1);
    expect(retried.statements.filter(({ sql }) => SALE_LOCATION_READ.test(sql))).toHaveLength(0);
  });

  it("reads the receipt original once to switch to paper", async () => {
    const v = await venue();
    const { orderId } = await invoice(v);
    const a4 = (await printInvoice(v, orderId)).body!.id as string;
    const { answer, reads } = await readsDuring(RECEIPT_ORIGINAL_READ, () =>
      toReceipt(v, orderId, a4),
    );
    expect(answer.status).toBe(200);
    expect(reads).toBe(1);
  });
});
