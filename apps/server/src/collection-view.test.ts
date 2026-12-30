import { createOpenOrder } from "./working-order-open.js";
import { readOrderHeader } from "./kitchen-ticket-items.js";
import { readPassRows } from "./working-order-pass.js";
import { listStationQueue } from "./working-order-station-queue.js";
import { enqueueOrderKitchenNoteChange } from "./kitchen-ticket-corrections.js";
import { createStation } from "./kitchen.js";
import { attachPrinterToStation } from "./station-printers.js";
import { printedLines } from "./testing/decode-ticket.js";
import { receiptPrinter, chooseVenuePrinters } from "./testing/venue-printing.js";
import { renderSavedPrintJobDocument } from "./print-job-document.js";
import { invoiceMail } from "./invoice-mail.js";
import { collectionCancellation } from "./partial-corrective.js";
import { TORTE } from "./testing/venue-dessert.js";
import { openSuccessorInstallation } from "@waitron/fiscal-verifactu/test/takeover-fixture.js";
import { SumUpCloudProvider } from "@waitron/payments-sumup";
import { FakeSumUp } from "@waitron/payments-sumup/src/testing/fake-sumup.js";
import { captureAlerts } from "@waitron/payments/test/capture-alerts.js";
import { invoiceSequence } from "@waitron/fiscal-verifactu/src/testing/returned-invoice.js";
import { personHolding, confineTo } from "./testing/session-holding.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  readReturnedOriginals,
  makeReturnedBatches,
  receiveReturnedOriginals,
} from "@waitron/fiscal-verifactu/src/handover-return.js";
import { tenderRefundIsLive } from "./tender-refund-sends.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { Hono } from "hono";
import { startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { createAlertRegistry, readOpenAlerts } from "./alerts.js";
import { mountAlertsApi } from "./alerts-api.js";
import { ALL_ALERT_CLAIMS } from "./modules.js";
import { parseTransactionsQuery } from "./find-bill-query.js";
import { readFindTransactions } from "./find-bill-transactions.js";
import { gateSeatOnStartClock } from "./start-clock-gate.js";
import { overpaidBillAlertSource } from "./overpaid-bill-alert.js";
import { guestBuild } from "./testing/guest-build.js";
import { createCustomerMenuApp } from "./customer-menu-public.js";
import { setReceiptContact } from "./testing/full-invoice-give-back.js";
import { fileCorrectionAutomatically } from "./invoice-correction-alerts.js";
import { storeFoundRefunds } from "./found-refunds.js";
import { readTillBill } from "./guest-split.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { createOrderKey } from "./collection-key.js";
import { cancelGuestCollection, reserveGuestCancellation } from "./collection-cancel-guest.js";
import { randomUUID } from "node:crypto";
import { VENUE_PRINTERS } from "./venue-printers.js";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import {
  handoverActivations,
  openVenueDatabase,
  collectionSchedule,
  drawerOpens,
  incidents,
  invoiceDeliveries,
  outgoingMail,
  invoiceCorrections,
  invoiceSeries,
  invoiceCorrectionRefunds,
  refunds,
  orderEvents,
  serviceCommands,
  printers,
  printJobs,
  departments,
  floorZones,
  products,
  sales,
  saleLines,
  saleVoids,
  tenders,
  readSettings,
  saveSettings,
  withTransaction,
  ticketItems,
  type Transaction,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { seedNode, seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  addProductToMenu,
  addSetMenuDishes,
  createExtraList,
  createMenu,
  createOptionList,
  createProduct,
  menuItems,
  requireMenuRoot,
  sectionMembers,
  setProductVariants,
  setTakeawayVatRate,
  saveCustomerMenuOnlineSettings,
  units,
  updateMenuDetails,
  updateOptionList,
  updateProduct,
  writeContentLanguages,
  writeProductModifiers,
} from "@waitron/menu";
import { uploadImage } from "@waitron/media";
import { samplePreparedImage } from "@waitron/media/testing/sample-image.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments, type PolledPaymentProvider } from "@waitron/payments";
import { decimal, formatNameWithQuantity, guestMenuWords } from "@waitron/shared";
import {
  updateDepartment,
  COLLECTION_PAUSE,
  COLLECTION_SETTINGS,
  readBusinessDayScheduleRevision,
  replaceMenuWeek,
  saveMenuPeriod,
  setRoutingCell,
} from "@waitron/venue-service";
import { releaseCollection } from "./collection-release.js";
import { placeCollectionOrder } from "./collection-send.js";
import { collectionOrderView, collectionPreview } from "./collection-view.js";
import { collectionLive, createPublicMenuView } from "./customer-menu-public-view.js";
import { readReceiptEmailDocument } from "./invoice-document.js";
import { startOnlinePayment } from "./online-payment.js";
import { customerNameOf, refundsSeenOn, send as staffRequest } from "./testing/bill-venue.js";
import { at, collectionLunch, addDeli } from "./testing/collection-lunch.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
const one = at("13:00").toISOString();
let lunch: Awaited<ReturnType<typeof collectionLunch>>;
let revision: number;

beforeEach(async () => {
  vi.setSystemTime(at("12:30"));
  lunch = await collectionLunch(suite.db);
  revision = 0;
  await settings(true);
  await withTransaction(suite.db, (tx) =>
    writeContentLanguages(tx, { defaultLanguage: "es", languages: ["es", "ca", "en"] }),
  );
});
afterEach(() => {
  vi.useRealTimers();
});

function settings(enabled: boolean) {
  const { zoneId } = lunch;
  const doc = { enabled, zoneId, preparationMinutes: 11, intervalMinutes: 60, limit: 50 };
  const change = {
    personId: null,
    expectedRevision: revision++,
    doc: { [lunch.departmentId]: doc },
  };
  return withTransaction(suite.db, (tx) => saveSettings(tx, COLLECTION_SETTINGS, change));
}

const productOf = async (name: string) =>
  (await suite.db.select().from(products).where(eq(products.name, name)))[0]!.id;
const publish = () => withTransaction(suite.db, (tx) => publishWorkingMenu(tx, lunch.menuId));
const pick = (menuItemId: string) => ({ menuItemId, variantId: null, options: [], extras: [] });
const steak = (quantity = 1) =>
  ({ key: "steak", kind: "dish", quantity, ...pick(lunch.venue.offerFor("Steak")) }) as const;

const order = (
  menuVersionId: string,
  dishes: object[] = [steak()],
  expectedTotal = "25.00",
  requested: string | null = one,
  departmentId?: string,
) => ({
  submissionId: randomUUID() as string,
  menuVersionId,
  expectedTotal,
  dishes,
  collection: {
    departmentId,
    at: requested,
    name: "Sam",
    email: "sam@example.org",
    language: "ca",
  },
});

async function place(body: ReturnType<typeof order>) {
  const { cfg } = lunch.venue;
  const deps = { db: suite.db, cfg, ring, serving: () => true, now: () => new Date() };
  const reply = await placeCollectionOrder(deps, body);
  if ("error" in reply) throw new Error(JSON.stringify(reply));
  return reply.workingOrderId;
}

const view = (id: string, language?: string) =>
  withTransaction(suite.db, (tx) =>
    collectionOrderView(tx, id, { now: new Date(), payment: null, language }),
  );

function pay(
  workingOrderId: string,
  amount = "25.00",
  state: "paid" | "pending" = "paid",
  externalRef: string = randomUUID(),
) {
  const { cfg, backend, clock } = lunch.venue;
  const checkoutId = randomUUID();
  const provider: PolledPaymentProvider = {
    provider: "sumup",
    initiate: async () =>
      state === "paid"
        ? { state, checkoutId, externalRef }
        : { state, checkoutId, url: "https://pay.example.org", declined: false },
    lookup: async () => null,
    cancel: async () => "cancelled",
  };
  const admission = testTradingAdmission();
  const applied = decimal(amount);
  const sent = { submissionId: randomUUID(), tip: decimal("0"), receiptEmail: "sam@example.org" };
  return startOnlinePayment(
    { db: suite.db, backend, clock, admission, invoiceEmailAvailable: async () => true },
    cfg,
    { workingOrderId, applied, ...sent },
    provider,
    "https://example.org",
  );
}

const transactions = () =>
  withTransaction(suite.db, (tx) =>
    readFindTransactions(tx, parseTransactionsQuery(new URLSearchParams({ preset: "any" }))),
  );

async function waitForRefund() {
  const [refund] = await suite.db.select().from(refunds);
  await vi.waitFor(() => expect(tenderRefundIsLive(suite.db, refund!.id)).toBe(false));
}

function uncertainRefund(email = true) {
  const { card } = lunch.venue;
  Object.defineProperty(card, "provider", { value: "sumup" });
  const send = vi
    .spyOn(card, "sendRefund")
    .mockResolvedValue({ kind: "uncertain", reason: "timeout" });
  const deps = {
    ...lunch.venue,
    admission: testTradingAdmission(),
    invoiceEmailAvailable: async () => email,
    refundProviderFor: async () => card,
  };
  const confirm = () =>
    vi.spyOn(card, "lookupRefund").mockResolvedValue({
      kind: "match",
      providerRefundRef: randomUUID(),
      outcome: "completed",
      providerStatus: "completed",
    });
  return { deps, send, confirm };
}

it.each(["before cancellation", "during refund"])(
  "returns a guest correction and the following sale to a copy from %s",
  async (when) => {
    const { db, cfg, adminId } = lunch.venue;
    const version = await publish();
    const id = await place(order(version));
    await pay(id);
    const key = await withTransaction(db, (tx) => createOrderKey(tx, ring, id));
    const folder = await mkdtemp(join(tmpdir(), "guest-return-"));
    onTestFinished(() => rm(folder, { recursive: true }));
    const snapshot = () => db.run(sql`vacuum into ${join(folder, "venue.db")}`);
    if (when === "before cancellation") snapshot();
    const { deps, confirm } = uncertainRefund();
    await cancelGuestCollection(deps, ring, key, randomUUID());
    await waitForRefund();
    if (when === "during refund") snapshot();
    confirm();
    await recoverTenderRefunds(deps);
    await pay(await place(order(version)));
    const records = await withTransaction(db, (tx) => readReturnedOriginals(tx, cfg.nodeId));
    const copy = await openVenueDatabase(folder);
    try {
      const destinationNodeId = await seedNode(copy.venue);
      await copy.venue.insert(handoverActivations).values({
        operationId: randomUUID(),
        scenario: "emergency",
        sourceNodeId: cfg.nodeId,
        destinationNodeId,
        personId: adminId,
        activatedAt: new Date().toISOString(),
        evidence: {
          purpose: "waitron.handover.declaration.v1",
          body: {},
          signerNodeId: destinationNodeId,
          signature: "signature",
        },
      });
      for (const batch of makeReturnedBatches(records))
        expect(
          await withTransaction(copy.venue, (tx) =>
            receiveReturnedOriginals(tx, cfg.nodeId, batch, new Date()),
          ),
        ).toMatchObject({ complete: when === "before cancellation" });
      expect(copy.venue.all(invoiceSequence)).toEqual([
        { position: 1, kind: "F2", total: 2500 },
        { position: 2, kind: "R5", total: -2500 },
        { position: 3, kind: "F2", total: 2500 },
      ]);
    } finally {
      await copy.close();
    }
  },
);

async function changeableOrder() {
  const menuVersionId = await publish();
  const id = await place(order(menuVersionId));
  await pay(id);
  const key = await withTransaction(suite.db, (tx) => createOrderKey(tx, ring, id));
  const { deps, send } = uncertainRefund();
  const submissionId = randomUUID();
  const press = (change = true) =>
    cancelGuestCollection(deps, ring, key, submissionId, "ca", change);
  return { id, menuVersionId, send, press };
}

it.each([false, true])(
  "shows the original basket and retries Change with just one refund, second department %s",
  async (second) => {
    const { id, menuVersionId, send, press } = await changeableOrder();
    if (second) await addDeli(suite.db, lunch);
    expect(await view(id)).toMatchObject({
      departmentId: lunch.departmentId,
      cancelUntil: at("12:49").toISOString(),
      basket: {
        menuVersionId,
        wantedAt: one,
        lines: [{ quantity: 1, setMenuId: null, picks: [{ menuItemId: steak().menuItemId }] }],
      },
    });
    const reply = await press();
    expect(reply).toMatchObject({ order: { state: "cancelled" } });
    await waitForRefund();
    expect(reply).not.toHaveProperty("basket");
    expect(await view(id)).not.toHaveProperty("basket");
    vi.setSystemTime(at("13:00"));
    expect(await press()).toEqual(reply);
    expect(await press(false)).toMatchObject({ error: { code: "submission.id_reused" } });
    expect(await suite.db.select().from(refunds)).toMatchObject([{ appliedAmount: 2500 }]);
    expect(send).toHaveBeenCalledTimes(1);
  },
);

it.each(["paused with Deli open", "pause", "closed", "cutoff", "no basket", "staff cancellation"])(
  "keeps the paid order when Change loses eligibility at %s",
  async (why) => {
    const { id, press } = await changeableOrder();
    if (why === "paused with Deli open") {
      expect(await view(id)).toHaveProperty("basket");
      await addDeli(suite.db, lunch);
    }
    if (why === "pause" || why === "paused with Deli open")
      await withTransaction(suite.db, (tx) =>
        saveSettings(tx, COLLECTION_PAUSE, {
          doc: { [lunch.departmentId]: { paused: true, until: null } },
          expectedRevision: 0,
          personId: null,
        }),
      );
    if (why === "closed") await settings(false);
    if (why === "cutoff") vi.setSystemTime(at("12:49"));
    if (why === "staff cancellation") {
      const [line] = await suite.db
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id));
      await suite.db.insert(orderEvents).values({
        kind: "dish.cancelled",
        lineId: line!.id,
        fromOrderId: id,
        actorId: lunch.venue.adminId,
      });
    }
    if (why === "no basket")
      await suite.db.delete(serviceCommands).where(eq(serviceCommands.scopeId, id));
    expect.soft(await view(id)).not.toHaveProperty("basket");
    const result = await press();
    if ("order" in result) await waitForRefund();
    expect(result).toMatchObject({
      status: 409,
      error: {
        code: ["pause", "closed", "paused with Deli open"].includes(why)
          ? "ordering.not_open"
          : "order.cannot_cancel",
      },
    });
    expect(await view(id)).toMatchObject({
      state: "received",
      cancelUntil: why === "cutoff" ? null : at("12:49").toISOString(),
    });
    expect(await suite.db.select().from(refunds)).toEqual([]);
    expect(await suite.db.select().from(invoiceCorrections)).toEqual([]);
  },
);

it("leaves a paid order intact when its card provider is disconnected", async () => {
  const { db } = lunch.venue;
  const id = await place(order(await publish()));
  await pay(id);
  const key = await withTransaction(db, (tx) => createOrderKey(tx, ring, id));
  const deps = { ...lunch.venue, admission: testTradingAdmission() };
  expect(await cancelGuestCollection(deps, ring, key, randomUUID())).toEqual({
    status: 409,
    error: { code: "order.refund_unavailable", params: { phone: null } },
  });
  expect(await view(id)).toMatchObject({ state: "received" });
  expect(await db.select().from(refunds)).toEqual([]);
  expect(await db.select().from(invoiceCorrections)).toEqual([]);
});

it.each(["email", "disabled", "refused", "no printer"])(
  "sends one refund and replays only the same cancellation even after expiry, delivery: %s",
  async (delivery) => {
    if (delivery !== "email")
      await withTransaction(suite.db, (tx) => setReceiptContact(tx, "venue@example.test"));
    await withTransaction(suite.db, (tx) => rename(tx, "Steak", "Steak"));
    const version = await publish();
    const id = await place(order(version));
    const other = await place(order(version));
    const keyFor = (orderId: string) =>
      withTransaction(suite.db, (tx) => createOrderKey(tx, ring, orderId));
    const key = await keyFor(id);
    const second = await keyFor(other);
    const { deps, send, confirm } = uncertainRefund(delivery !== "disabled");
    const submissionId = randomUUID();
    const cancel = (pass = key, press: string = submissionId, language?: string) =>
      cancelGuestCollection(deps, ring, pass, press, language);
    expect(await cancel("invalid")).toMatchObject({ status: 401, error: { code: "pass.invalid" } });
    expect(await cancel()).toMatchObject({
      status: 409,
      error: { code: "order.cannot_cancel", params: { state: "waiting_for_payment" } },
    });
    await pay(id);
    const menu = createPublicMenuView(suite.db, deps.cfg.locale);
    onTestFinished(menu.close);
    const origin = "https://guest.example.org";
    const app = createCustomerMenuApp(
      await guestBuild(),
      { ...menu, cancelOrder: cancel },
      async () => true,
      () => {},
      undefined,
      async () => origin,
    );
    let release!: () => void;
    const provider = new Promise<void>((resolve) => {
      release = resolve;
    });
    let competing;
    send.mockImplementationOnce(async () => {
      competing = await cancel(key, randomUUID());
      await provider;
      return { kind: "uncertain", reason: "timeout" };
    });
    const response = await app.request("/_order/api/cancel", {
      method: "POST",
      headers: {
        origin,
        "Accept-Language": "ca",
        authorization: "Bearer " + key,
        "content-type": "application/json",
      },
      body: JSON.stringify({ submissionId }),
    });
    release();
    await waitForRefund();
    expect(competing).toMatchObject({
      status: 409,
      error: { code: "order.cannot_cancel", params: { state: "cancelled" } },
    });
    expect(response.status).toBe(200);
    const result = { order: await response.json() };
    expect(result).toMatchObject({ order: { dishes: (await view(id, "ca")).dishes } });
    expect(result).toMatchObject({ order: { state: "cancelled", refunded: null, paid: "25.00" } });
    const history = (state: string) => ({
      history: {
        total: "0.00",
        payments: [
          { method: "card", applied: "25.00", refunds: [{ state, appliedAmount: "25.00" }] },
        ],
      },
    });
    expect(result.order).toMatchObject(history("pending"));
    await suite.db
      .update(workingOrders)
      .set({ beforeRestore: true })
      .where(eq(workingOrders.id, other));
    expect(await cancel(second, randomUUID())).toMatchObject({
      status: 409,
      error: { code: "copied_bill.unanswered" },
    });
    expect(await cancel(second)).toMatchObject({
      status: 409,
      error: { code: "submission.id_reused" },
    });
    vi.setSystemTime(new Date(Date.parse(one) + 86400000));
    expect(await cancel()).toEqual(result);
    expect(await cancel(key, randomUUID())).toMatchObject({
      status: 410,
      error: { code: "order.closed" },
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(await suite.db.select().from(refunds)).toMatchObject([
      { state: "pending", sendCount: 1 },
    ]);
    const [request] = await suite.db.select().from(invoiceCorrections);
    const file = () => fileCorrectionAutomatically(deps, request!.id, null);
    expect(await file()).toBe(false);
    expect(await suite.db.select().from(sales).where(isNotNull(sales.correctsSaleId))).toEqual([]);
    const [original] = await suite.db.select().from(sales);
    confirm();
    const [printer] = await suite.db.select().from(printers);
    if (delivery !== "no printer")
      await withTransaction(suite.db, (tx) =>
        saveSettings(tx, VENUE_PRINTERS, {
          doc: { receiptPrinterId: printer!.id, invoicePrinterId: null },
          expectedRevision: 0,
          personId: null,
        }),
      );
    if (delivery === "refused" || delivery === "no printer")
      suite.db
        .run(sql`update outgoing_mail set status = 'rejected', failure_code = 'mail.address_refused'
      where subject_id in (select id from invoice_deliveries where sale_id = ${original!.id})`);
    await recoverTenderRefunds(deps);
    expect(await view(id)).toMatchObject({ refunded: "25.00", ...history("completed") });
    expect(await suite.db.select().from(invoiceCorrections)).toMatchObject([{ state: "filed" }]);
    expect(await file()).toBe(false);
    const corrections = await suite.db
      .select()
      .from(sales)
      .where(eq(sales.correctsSaleId, original!.id));
    expect(corrections).toMatchObject([
      {
        source: "customer",
        deviceId: null,
        operatorId: null,
        total: -2500,
        vatBreakdown: original!.vatBreakdown.map(({ rate, base, tax }) => ({
          rate,
          base: "-" + base,
          tax: "-" + tax,
        })),
      },
    ]);
    if (delivery === "email") {
      const { backend, cfg } = lunch.venue;
      const [row] = await suite.db
        .select()
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.saleId, corrections[0]!.id));
      const [mail] = await suite.db
        .select()
        .from(outgoingMail)
        .where(eq(outgoingMail.subjectId, row!.id));
      const owner = invoiceMail({
        db: suite.db,
        readDocument: (tx, d) => readReceiptEmailDocument(backend, tx, cfg, d.saleId),
      });
      const message = await owner.compose(row!, mail!);
      const sentence =
        guestMenuWords("ca", "es").text.cardReturn!.replace("{price}", "25,00\u00a0€") + ".";
      expect(message.text).toContain(sentence);
      expect(message.staffNotice).toMatchObject({
        class: "invoice",
        facts: { cancellation: { number: (await view(id)).number, amount: "25.00" } },
      });
      const copy = await owner.compose({ ...row!, recipient: "copy@example.org" }, mail!);
      expect(copy.text).not.toContain(sentence);
      expect(copy.staffNotice).toMatchObject({ class: "invoice" });
      expect(copy.staffNotice).not.toHaveProperty("facts.cancellation");
    }
    const { rows } = await transactions();
    expect(rows.find((row) => row.type === "refund")).toMatchObject({
      saleId: original!.id,
      staff: null,
      amount: "-25.00",
    });
    expect(rows.find((row) => row.saleId === corrections[0]!.id)).toMatchObject({
      staff: null,
      amount: "-25.00",
    });
    const jobs = await suite.db
      .select()
      .from(printJobs)
      .where(eq(printJobs.saleId, corrections[0]!.id));
    expect(jobs).toEqual([]);
    expect(await alertsOf(lunch.venue, corrections[0]!.id)).toEqual(
      delivery === "email" ? [] : ["failed"],
    );
    expect(
      await suite.db
        .select()
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.saleId, corrections[0]!.id)),
    ).toMatchObject([
      delivery === "email" || delivery === "disabled"
        ? {
            medium: "email",
            recipient: "sam@example.org",
            personId: null,
            status: delivery === "email" ? "queued" : "failed",
          }
        : { medium: "receipt", personId: null, status: "failed" },
    ]);
  },
);

it.each(["close", "card", "cash"])("lets staff finish a declined guest refund: %s", async (way) => {
  const { venue } = lunch;
  const { card, pool, cookie, operatorId, adminId } = venue;
  const db = suite.db;
  const id = await place(order(await publish()));
  const key = await withTransaction(db, (tx) => createOrderKey(tx, ring, id));
  await pay(id);
  Object.defineProperty(card, "provider", { value: "sumup" });
  using provider = vi.spyOn(pool, "get").mockResolvedValue(card);
  void provider;
  card.scriptNextRefund({ made: "failed", answer: "made" });
  const deps = { ...venue, admission: testTradingAdmission(), refundProviderFor: async () => card };
  expect(await cancelGuestCollection(deps, ring, key, randomUUID())).toMatchObject({
    order: { state: "cancelled", refunded: null },
  });
  await waitForRefund();
  const [failed] = await db.select().from(refunds);
  expect(failed).toMatchObject({ state: "failed", requestedBy: null });
  const [schedule] = await db.select().from(collectionSchedule);
  expect(schedule!.cancelledAt).toBe(failed!.createdAt);
  const owed = () =>
    withTransaction(db, async (tx) =>
      (await overpaidBillAlertSource().read({ tx, now: new Date() })).filter(
        (row) => row.code === "bill.collection_refund_owed" && row.params?.orderId === id,
      ),
    );
  expect(await owed()).toMatchObject([{ params: { amount: "25.00" } }]);
  expect(await view(id)).toMatchObject({ refundDeclined: { phone: null } });
  const [department] = await db.select().from(departments);
  await seedDepartmentReceipt(db, department!.id, { phone: "922 123 456" });
  await db.update(departments).set({ active: false }).where(eq(departments.id, department!.id));
  expect(await view(id)).toMatchObject({ refundDeclined: { phone: "922 123 456" } });
  await db.update(departments).set({ active: true }).where(eq(departments.id, department!.id));
  const [guest] = await db.select().from(invoiceCorrections);
  const url = `/api/transactions/${guest!.originalSaleId}/give-back`;
  const ask = { purpose: "goodwill", amount: "25.00", extra: "0.00", way: failed!.tenderId };
  const app = venue.appWith({ invoiceEmailAvailable: async () => true });
  const post = (route: string, body: object) => staffRequest(app, cookie, "POST", route, body);
  const preview = () => post(url + "/preview", ask);
  expect(await preview()).toMatchObject({
    status: 409,
    json: { code: "invoice_correction.already_open" },
  });
  const override = { personId: adminId, pin: "1234" };
  if (way !== "close") {
    if (way === "cash") {
      const paid = await post(`/api/invoice-corrections/${guest!.id}/cash`, {
        submissionId: randomUUID(),
        amount: "25.00",
        tenderId: failed!.tenderId,
        override,
      });
      expect(paid, JSON.stringify(paid.json)).toMatchObject({ status: 200 });
    } else {
      card.scriptNextRefund({ made: "completed", answer: "made" });
      const route = `/api/transactions/${guest!.originalSaleId}/refunds`;
      const request = {
        submissionId: randomUUID(),
        tenderId: failed!.tenderId,
        appliedAmount: "25.00",
        tipAmount: "0.00",
        reason: "Cancelled",
        invoiceCorrectionId: guest!.id,
      };
      expect(await post(route, request)).toMatchObject({
        status: 403,
        json: { code: "authorization.not_permitted", params: { permission: "sale.rectify" } },
      });
      expect(await db.select().from(refunds)).toMatchObject([{ state: "failed" }]);
      const pin = "8642";
      const rectifier = await personHolding(db, ["sale.rectify"], { pinHash: fixturePinHash(pin) });
      const retryAs = (personId: string) =>
        post(route, { ...request, override: { personId, pin } });
      expect(await retryAs(rectifier)).toMatchObject({
        status: 403,
        json: { params: { permission: "payment.take" } },
      });
      await confineTo(db, operatorId, ["sale.rectify"]);
      const payer = await personHolding(db, ["payment.take"], { pinHash: fixturePinHash(pin) });
      expect(await retryAs(payer)).toMatchObject({
        status: 403,
        json: { params: { permission: "sale.rectify" } },
      });
      expect(await db.select().from(refunds)).toMatchObject([{ state: "failed" }]);
      const retry = await post(route, { ...request, override });
      expect(retry).toMatchObject({ status: 200 });
    }
    expect(await owed()).toEqual([]);
    expect(await view(id)).toMatchObject({
      refundDeclined: null,
      refunded: way === "card" ? "25.00" : null,
      refundedCash: way === "cash" ? "25.00" : null,
    });
    expect(await db.select().from(invoiceCorrections)).toMatchObject([
      { state: "filed", endedBy: operatorId },
    ]);
    expect(await fileCorrectionAutomatically(deps, guest!.id, null)).toBe(false);
    expect(
      await db.select().from(sales).where(eq(sales.correctsSaleId, guest!.originalSaleId)),
    ).toMatchObject([{ total: -2500, authorizedBy: adminId }]);
    const [filed] = await db.select().from(invoiceCorrections);
    const cancellation = await withTransaction(db, (tx) =>
      collectionCancellation(tx, filed!.correctiveSaleId!, "sam@example.org"),
    );
    expect(cancellation).toEqual(
      way === "card" ? { number: (await view(id)).number, amount: "25.00" } : undefined,
    );
    expect(
      await db
        .select()
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.saleId, filed!.correctiveSaleId!)),
    ).toMatchObject([
      { medium: "email", recipient: "sam@example.org", personId: operatorId, status: "queued" },
    ]);
    return;
  }
  expect(await post(`/api/invoice-corrections/${guest!.id}/close`, { override })).toMatchObject({
    status: 200,
  });
  expect(await owed()).toHaveLength(1);
  const [reason] = db.all<{ id: string }>(sql`select id from adjustment_reasons limit 1`);
  const retry = await preview();
  expect(retry.status).toBe(200);
  expect(
    await post(url, {
      ...ask,
      expected: retry.json.parts,
      refundsSeen: await refundsSeenOn(app, cookie, guest!.originalSaleId),
      override,
      reasonId: reason!.id,
      note: "Cancelled",
      submissionIds: {
        refund: randomUUID(),
        extra: randomUUID(),
        correction: randomUUID(),
        leg: randomUUID(),
      },
    }),
  ).toMatchObject({ status: 200, json: { parts: [{ state: "completed" }] } });
  expect(await owed()).toEqual([]);
  expect((await transactions()).rows.find((row) => row.type === "refund")).toMatchObject({
    staff: { id: operatorId },
    amount: "-25.00",
  });
  expect(await view(id)).toMatchObject({ state: "cancelled", refunded: "25.00" });
  expect(await db.select().from(invoiceCorrections)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: guest!.id, state: "discarded", endedBy: operatorId }),
      expect.objectContaining({ state: "filed", requestedBy: operatorId, authorizedBy: adminId }),
    ]),
  );
  expect(
    await db.select().from(sales).where(eq(sales.correctsSaleId, guest!.originalSaleId)),
  ).toMatchObject([{ total: -2500, source: "device", deviceId: venue.deviceId }]);
  expect(await db.select().from(refunds).where(eq(refunds.state, "completed"))).toMatchObject([
    { requestedBy: operatorId, authorizedBy: operatorId, tenderId: failed!.tenderId },
  ]);
});

const alertRegistry = createAlertRegistry({
  claims: ALL_ALERT_CLAIMS,
  sources: [overpaidBillAlertSource()],
});

/** The alert saved once SumUp has shown `amount` of the order's payment returned. */
const returnedAlert = (orderId: string, amount: string) => ({
  kind: "event",
  code: "bill.collection_refunded_elsewhere",
  area: "bills",
  screen: "orders",
  severity: "warning",
  params: { orderId, orderNumber: expect.any(Number), amount },
});

/** An order paid with 25.00 through SumUp, and what this box's alert and the guest say of it. */
async function paidThroughSumUp() {
  const { db } = lunch.venue;
  const client = new FakeSumUp();
  const checkout = client.hold({
    foreignTransactionId: randomUUID(),
    status: "SUCCESSFUL",
    amount: decimal("25.00"),
    refundEvents: [],
  });
  const { id: externalRef } = (await client.findTransaction({ clientTransactionId: checkout }))!;
  const id = await place(order(await publish()));
  await pay(id, "25.00", "paid", externalRef);
  const key = await withTransaction(db, (tx) => createOrderKey(tx, ring, id));
  const box = (db = lunch.venue.db, cfg = lunch.venue.cfg) => {
    const sumup = new SumUpCloudProvider({
      captureAlerts,
      client,
      db,
      incidents: () => Promise.resolve(true),
    });
    const deps = {
      ...lunch.venue,
      db,
      cfg,
      admission: testTradingAdmission(),
      invoiceEmailAvailable: async () => true,
      refundProviderFor: async () => sumup,
    };
    const settled = () =>
      vi.waitFor(async () => {
        for (const row of await db.select().from(refunds))
          expect(tenderRefundIsLive(db, row.id)).toBe(false);
      });
    const cancel = async (submissionId: string = randomUUID()) => {
      expect(await cancelGuestCollection(deps, ring, key, submissionId)).toMatchObject({
        order: { state: "cancelled" },
      });
      await settled();
      await recoverTenderRefunds(deps);
    };
    const says = () =>
      withTransaction(db, async (tx) => {
        const { refunded, refundedCash, refundDeclined } = await collectionOrderView(tx, id, {
          now: new Date(),
          payment: null,
          language: undefined,
        });
        const alerts = await readOpenAlerts(
          tx,
          { registry: alertRegistry, now: new Date(), log: () => {} },
          new Set(["report.view"]),
        );
        return {
          alerts: alerts
            .filter((row) => row.code.startsWith("bill.collection_"))
            .map(({ kind, code, area, screen, severity, params }) => ({
              kind,
              code,
              area,
              screen,
              severity,
              params,
            })),
          guest: { refunded, refundedCash, refundDeclined },
        };
      });
    const corrections = () =>
      db.select({ total: sales.total }).from(sales).where(isNotNull(sales.correctsSaleId));
    return { sumup, deps, settled, cancel, says, corrections };
  };
  /** A refund SumUp made that no box of the venue asked for. */
  const outside = (amount: string) =>
    client.addRefundEvent(externalRef, {
      id: randomUUID(),
      status: "REFUNDED",
      amount: decimal(amount),
      timestamp: new Date().toISOString(),
    });
  /** Staff refund part of the guest's open request on this box, by card or in cash. */
  const give = async (way: "card" | "cash", amount: string) => {
    const { venue } = lunch;
    const { sumup, settled } = box();
    using provider = vi.spyOn(venue.pool, "get").mockResolvedValue(sumup);
    void provider;
    const [request] = await db.select().from(invoiceCorrections);
    const [{ tenderId } = { tenderId: null }] = await db.select().from(refunds);
    const common = {
      submissionId: randomUUID(),
      tenderId,
      override: { personId: venue.adminId, pin: "1234" },
    };
    const reply = await staffRequest(
      venue.appWith({ invoiceEmailAvailable: async () => true }),
      venue.cookie,
      "POST",
      way === "cash"
        ? `/api/invoice-corrections/${request!.id}/cash`
        : `/api/transactions/${request!.originalSaleId}/refunds`,
      way === "cash"
        ? { ...common, amount }
        : {
            ...common,
            appliedAmount: amount,
            tipAmount: "0.00",
            reason: "Cancelled",
            invoiceCorrectionId: request!.id,
          },
    );
    await settled();
    return reply;
  };
  const ask = (method: "GET" | "POST", url: string, body?: object) =>
    staffRequest(
      lunch.venue.appWith({ invoiceEmailAvailable: async () => true }),
      lunch.venue.cookie,
      method,
      url,
      body,
    );
  /** Previews a refund of 5.00 to the card on `from`; each call of the answer sends the same
   * press. */
  const giveFive = async (from: ReturnType<typeof box>, lineId?: string) => {
    const { venue } = lunch;
    const provider = vi.spyOn(venue.pool, "get").mockResolvedValue(from.sumup);
    onTestFinished(() => provider.mockRestore());
    const [tender] = await db.select().from(tenders);
    const url = `/api/transactions/${tender!.saleId}/give-back`;
    const request = {
      ...(lineId ? { purpose: "dishes", lineIds: [lineId] } : { purpose: "goodwill" }),
      amount: "5.00",
      extra: "0.00",
      way: tender!.id,
    };
    const preview = await ask("POST", `${url}/preview`, request);
    const [reason] = db.all<{ id: string }>(sql`select id from adjustment_reasons limit 1`);
    const body = {
      ...request,
      expected: preview.json.parts,
      refundsSeen: (await ask("GET", url)).json.refundIds,
      override: { personId: venue.adminId, pin: "1234" },
      reasonId: reason!.id,
      note: "Goodwill",
      submissionIds: {
        refund: randomUUID(),
        extra: randomUUID(),
        correction: randomUUID(),
        leg: randomUUID(),
      },
    };
    return async () => {
      const answer = await ask("POST", url, body);
      await from.settled();
      return answer;
    };
  };
  return { id, key, client, box, outside, give, ask, giveFive };
}

it("says the money is back when the guest presses again on the box that took over", async () => {
  const { venue } = lunch;
  const { id, client, box } = await paidThroughSumUp();
  const folder = await mkdtemp(join(tmpdir(), "guest-returned-"));
  onTestFinished(() => rm(folder, { recursive: true }));
  venue.db.run(sql`vacuum into ${join(folder, "venue.db")}`);
  const old = box();
  const press = randomUUID();
  await old.cancel(press);
  expect(await old.says()).toEqual({
    alerts: [],
    guest: { refunded: "25.00", refundedCash: null, refundDeclined: null },
  });
  const copy = await openVenueDatabase(folder);
  try {
    const { nodeId: sourceNodeId } = venue.cfg;
    const nodeId = await withTransaction(copy.venue, async (tx) => {
      const node = await seedNode(tx);
      await openSuccessorInstallation(tx, sourceNodeId, node);
      await tx.insert(invoiceSeries).values([
        { nodeId: node, code: "NR", purpose: "corrective" },
        { nodeId: node, code: "NF", purpose: "full_corrective" },
      ]);
      return node;
    });
    await copy.venue.insert(handoverActivations).values({
      operationId: randomUUID(),
      scenario: "emergency",
      sourceNodeId,
      destinationNodeId: nodeId,
      personId: venue.adminId,
      activatedAt: new Date().toISOString(),
      evidence: {
        purpose: "waitron.handover.declaration.v1",
        body: {},
        signerNodeId: nodeId,
        signature: "signature",
      },
    });
    const taken = box(copy.venue, { ...venue.cfg, nodeId });
    expect(client.sendRefundCalls).toHaveLength(1);
    await taken.cancel(press);
    expect(client.sendRefundCalls).toHaveLength(1);
    expect(await copy.venue.select().from(refunds)).toMatchObject([{ state: "failed" }]);
    expect(await taken.corrections()).toEqual([]);
    expect(await taken.says()).toEqual({
      alerts: [returnedAlert(id, "25.00")],
      guest: { refunded: "25.00", refundedCash: null, refundDeclined: null },
    });

    const records = await withTransaction(venue.db, (tx) =>
      readReturnedOriginals(tx, sourceNodeId),
    );
    for (const batch of makeReturnedBatches(records))
      expect(
        await withTransaction(copy.venue, (tx) =>
          receiveReturnedOriginals(tx, sourceNodeId, batch, new Date()),
        ),
      ).toMatchObject({ complete: true });
    expect(await taken.corrections()).toEqual([{ total: -2500 }]);
    await recoverTenderRefunds(taken.deps);
    expect(await copy.venue.select().from(incidents)).toMatchObject([
      { acknowledgedAt: expect.any(String), acknowledgedBy: null },
    ]);
    expect(await taken.says()).toEqual({
      alerts: [],
      guest: { refunded: "25.00", refundedCash: null, refundDeclined: null },
    });
  } finally {
    await copy.close();
  }
});

it("keeps the cancellation and owes only the rest when SumUp shows a part returned", async () => {
  const { client, box, outside, ask, give } = await paidThroughSumUp();
  outside("5.00");
  await box().cancel();
  expect(client.sendRefundCalls).toEqual([]);
  expect(await box().says()).toMatchObject({
    alerts: [{ code: "bill.collection_refund_owed", params: { amount: "20.00" } }],
    guest: { refunded: "5.00" },
  });
  const [request] = await lunch.venue.db.select().from(invoiceCorrections);
  const url = `/api/invoice-corrections/${request!.id}`;
  const found = { returned: "5.00", collectionCancelled: true };
  expect((await ask("GET", url)).json).toMatchObject({ ...found, left: "25.00" });
  expect(await give("card", "20.00")).toMatchObject({ status: 200 });
  const paid = (await ask("GET", url)).json;
  expect(paid).toMatchObject({
    ...found,
    moneyBack: "20.00",
    left: "5.00",
    fileNow: { gross: "25.00" },
  });
  expect(
    await ask("POST", url + "/file", {
      expectedSplit: (paid.fileNow as { vatBreakdown: unknown }).vatBreakdown,
      override: { personId: lunch.venue.adminId, pin: "1234" },
    }),
  ).toMatchObject({ status: 200 });
  expect(await box().corrections()).toEqual([{ total: -2500 }]);
});

it("refuses cash once SumUp has shown the cancelled order's payment returned", async () => {
  const { db } = lunch.venue;
  const { client, box, outside, give, ask } = await paidThroughSumUp();
  outside("25.00");
  await box().cancel();
  const before = await db.select().from(refunds);
  const jobs = await db.select().from(printJobs);
  expect(await give("cash", "25.00")).toEqual({
    status: 409,
    json: { code: "tender.refunded_elsewhere", params: { money: "25.00" } },
  });
  expect(await db.select().from(refunds)).toEqual(before);
  expect(await db.select().from(drawerOpens)).toEqual([]);
  expect(await db.select().from(printJobs)).toEqual(jobs);
  expect(await box().corrections()).toEqual([]);

  const [request] = await db.select().from(invoiceCorrections);
  const refund = `/api/tender-refunds/${before[0]!.id}`;
  const override = { personId: lunch.venue.adminId, pin: "1234" };
  expect(await ask("GET", `/api/invoice-corrections/${request!.id}`)).toMatchObject({
    json: { state: "open", left: "25.00", returned: "25.00" },
  });
  const failed = { json: { state: "failed", returned: "25.00" } };
  expect(await ask("GET", refund)).toMatchObject(failed);
  expect(await ask("POST", `${refund}/retry`, { override })).toMatchObject(failed);

  vi.spyOn(SumUpCloudProvider.prototype, "existingRefundRefs").mockResolvedValueOnce([]);
  vi.spyOn(SumUpCloudProvider.prototype, "lookupCompletedRefunds").mockResolvedValueOnce({
    kind: "unknown",
  });
  client.scriptNextSendRefund({ httpStatus: 409 });
  expect(await give("card", "25.00")).toMatchObject(failed);
  expect(client.sendRefundCalls).toHaveLength(1);
  expect(await db.select().from(refunds).where(eq(refunds.sendCount, 1))).toMatchObject([
    { state: "failed", providerStatus: null },
  ]);

  vi.spyOn(SumUpCloudProvider.prototype, "existingRefundRefs").mockResolvedValueOnce([]);
  client.scriptNextSendRefund({ made: "REFUNDED", throws: true });
  expect(await give("card", "25.00")).toMatchObject({ json: { state: "pending" } });
  expect(client.sendRefundCalls).toHaveLength(2);
  expect(await box().says()).toMatchObject({
    guest: { refunded: "25.00", refundedCash: null, refundDeclined: null },
  });
});

it("refuses cash when SumUp returns the payment while the guest's refund is being sent", async () => {
  const { db } = lunch.venue;
  const { id, client, box, outside, give } = await paidThroughSumUp();
  const send = client.sendRefund.bind(client);
  vi.spyOn(client, "sendRefund").mockImplementationOnce((params) => {
    outside("25.00");
    return send(params);
  });
  client.scriptNextSendRefund({ httpStatus: 409 });
  await box().cancel();
  expect(client.sendRefundCalls).toHaveLength(1);
  const before = await db.select().from(refunds);
  expect(before).toMatchObject([{ state: "failed", providerStatus: "completed", sendCount: 1 }]);
  const jobs = await db.select().from(printJobs);
  expect(await box().says()).toEqual({
    alerts: [returnedAlert(id, "25.00")],
    guest: { refunded: "25.00", refundedCash: null, refundDeclined: null },
  });
  expect(await give("cash", "25.00")).toEqual({
    status: 409,
    json: { code: "tender.refunded_elsewhere", params: { money: "25.00" } },
  });
  expect(await db.select().from(refunds)).toEqual(before);
  expect(await db.select().from(drawerOpens)).toEqual([]);
  expect(await db.select().from(printJobs)).toEqual(jobs);
  expect(await box().corrections()).toEqual([]);
});

it("owes the guest a cancelled order's money, unsent, when SumUp gives no answer", async () => {
  const { db } = lunch.venue;
  const { id, key, client, box, give } = await paidThroughSumUp();
  const { deps, settled, says } = box();
  const look = vi.spyOn(client, "findTransaction").mockRejectedValue(new Error("unreachable"));
  await cancelGuestCollection(deps, ring, key, randomUUID());
  await settled();
  expect(await db.select().from(refunds)).toMatchObject([
    { state: "failed", sentAt: null, sendCount: 0 },
  ]);
  expect(await says()).toMatchObject({
    alerts: [{ code: "bill.collection_refund_owed", params: { orderId: id, amount: "25.00" } }],
    guest: { refunded: null, refundedCash: null, refundDeclined: { phone: null } },
  });
  expect(client.sendRefundCalls).toEqual([]);

  look.mockRestore();
  await recoverTenderRefunds(deps);
  expect(client.sendRefundCalls).toEqual([]);
  expect(await give("card", "25.00")).toMatchObject({ json: { state: "completed" } });
  expect(client.sendRefundCalls).toHaveLength(1);
  expect(await says()).toEqual({
    alerts: [],
    guest: { refunded: "25.00", refundedCash: null, refundDeclined: null },
  });
});

it("shows the lower dish price while the card refund is pending", async () => {
  const { id, box, giveFive, client } = await paidThroughSumUp();
  const [line] = await suite.db.select().from(saleLines);
  const from = box();
  const press = await giveFive(from, line!.id);
  client.scriptNextSendRefund({ made: "REFUNDED", throws: true });
  await press();
  expect(await view(id)).toMatchObject({
    history: { total: "20.00", payments: [{ refunds: [{ state: "pending" }] }] },
    dishes: [{ price: "20.00" }],
  });
});

it("does not describe a reduction on a named dish as goodwill", async () => {
  const { id, box, giveFive } = await paidThroughSumUp();
  const [line] = await suite.db.select().from(saleLines);
  const from = box();
  const press = await giveFive(from, line!.id);
  expect((await press()).status).toBe(200);
  expect(await from.corrections()).toEqual([{ total: -500 }]);
  const { history, dishes } = await view(id);
  expect(dishes).toMatchObject([{ price: "20.00" }]);
  expect(history).toMatchObject({ total: "20.00" });
  expect(history).not.toHaveProperty("reduction");
});

it("keeps a goodwill reduction separate from the price of a paid dish", async () => {
  const { id, box, giveFive } = await paidThroughSumUp();
  const from = box();
  const press = await giveFive(from);
  expect((await press()).status).toBe(200);
  expect(await from.corrections()).toEqual([{ total: -500 }]);
  expect(await view(id)).toMatchObject({
    dishes: [{ price: "25.00" }],
    history: {
      reduction: "5.00",
      total: "20.00",
      payments: [{ applied: "25.00", refunds: [{ state: "completed", appliedAmount: "5.00" }] }],
    },
  });
  expect(await view(id)).not.toHaveProperty("basket");
  await from.cancel();
  const cancelled = await view(id);
  expect(cancelled).toMatchObject({ state: "cancelled", history: { total: "0.00" } });
  expect(cancelled.history).not.toHaveProperty("reduction");
});

it("says nothing was returned after only an ordinary failure", async () => {
  const { client, box, ask, giveFive } = await paidThroughSumUp();
  client.scriptNextSendRefund({ httpStatus: 409 });
  const pressed = await giveFive(box());
  expect((await pressed()).json).toMatchObject({ refusal: { code: "give_back.refund_failed" } });
  client.scriptNextSendRefund({ httpStatus: 409 });
  await box().cancel();
  const [request] = await lunch.venue.db
    .select()
    .from(invoiceCorrections)
    .where(eq(invoiceCorrections.state, "open"));
  const rows = await lunch.venue.db.select().from(refunds);
  expect(rows).toHaveLength(2);
  for (const url of [
    `/api/invoice-corrections/${request!.id}`,
    ...rows.map((row) => `/api/tender-refunds/${row.id}`),
  ]) {
    const read = await ask("GET", url);
    expect(read.status).toBe(200);
    expect(read.json).not.toHaveProperty("returned");
  }
});

it.each(["partial", "mixed"])(
  "keeps the plain receipt when staff file a %s repayment",
  async (kind) => {
    const { client, box, give, ask } = await paidThroughSumUp();
    client.scriptNextSendRefund({ httpStatus: 409 });
    await box().cancel();
    if (kind === "mixed") expect(await give("cash", "15.00")).toMatchObject({ status: 200 });
    expect(await give("card", "10.00")).toMatchObject({ status: 200 });
    const [request] = await suite.db.select().from(invoiceCorrections);
    const url = `/api/invoice-corrections/${request!.id}`;
    const preview = await ask("GET", url);
    expect(preview.json.fileNow).toMatchObject({ gross: kind === "mixed" ? "25.00" : "10.00" });
    const filed = await ask("POST", url + "/file", {
      expectedSplit: (preview.json.fileNow as { vatBreakdown: unknown }).vatBreakdown,
      override: { personId: lunch.venue.adminId, pin: "1234" },
    });
    expect(filed.status, JSON.stringify(filed.json)).toBe(200);
    const [correction] = await suite.db.select().from(invoiceCorrections);
    expect(correction).toMatchObject({ state: "filed" });
    expect(
      await withTransaction(suite.db, (tx) =>
        collectionCancellation(tx, correction!.correctiveSaleId!, "sam@example.org"),
      ),
    ).toBeUndefined();
  },
);

it("owes a cancelled order's guest nothing once the payment check has found the refund", async () => {
  const { db, cfg } = lunch.venue;
  const { id, client, box } = await paidThroughSumUp();
  client.scriptNextSendRefund({ httpStatus: 409 });
  await box().cancel();
  expect(await box().says()).toMatchObject({
    alerts: [{ code: "bill.collection_refund_owed", params: { orderId: id, amount: "25.00" } }],
  });
  const [payment] = await db.select().from(payments);
  const now = new Date();
  const refund = { providerRefundRef: "in-app", amount: decimal("25.00"), at: now };
  await withTransaction(db, (tx) =>
    storeFoundRefunds(tx, { nodeId: cfg.nodeId, now }, payment!.id, [refund]),
  );
  expect(await box().says()).toEqual({
    alerts: [],
    guest: { refunded: "25.00", refundedCash: null, refundDeclined: null },
  });
  expect(await box().corrections()).toEqual([]);
  const bill = await withTransaction(db, (tx) => readTillBill(tx, { cfg }, id, now));
  expect(bill.outstanding).toBe("25.00");
  expect(bill).not.toHaveProperty("payAgain");
  expect(await cashAgain(id)).toMatchObject({
    status: 409,
    json: { code: "bill.nothing_outstanding" },
  });
});

/** Staff press Cash, 25.00, for an online order they see as owing it. */
const cashAgain = (id: string) =>
  staffRequest(
    lunch.venue.appWith({ invoiceEmailAvailable: async () => true }),
    lunch.venue.cookie,
    "POST",
    `/api/working-orders/${id}/payments`,
    {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "25.00",
      applied: "25.00",
      tip: "0.00",
      shownInvoice: null,
      expectedEdit: null,
    },
  );

it("takes the money again for an online order that was not cancelled", async () => {
  const { db, cfg } = lunch.venue;
  const { id } = await paidThroughSumUp();
  const [payment] = await db.select().from(payments);
  const now = new Date();
  await withTransaction(db, (tx) =>
    storeFoundRefunds(tx, { nodeId: cfg.nodeId, now }, payment!.id, [
      { providerRefundRef: "in-app", amount: decimal("25.00"), at: now },
    ]),
  );
  const answer = await cashAgain(id);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  expect(answer.json).toMatchObject({ outcome: "received", balance: { outstanding: "0.00" } });
});

it("counts this box's own card refund apart from what SumUp's app returned", async () => {
  const { id, client, box, outside, give } = await paidThroughSumUp();
  client.scriptNextSendRefund({ httpStatus: 409 });
  await box().cancel();
  expect(await give("card", "10.00")).toMatchObject({ status: 200 });
  outside("15.00");
  const declined = { refunded: "10.00", refundedCash: null, refundDeclined: { phone: null } };
  const unseen = await box().says();
  expect(unseen).toMatchObject({
    alerts: [{ code: "bill.collection_refund_owed", params: { amount: "15.00" } }],
    guest: declined,
  });
  expect(client.sendRefundCalls).toHaveLength(2);
  expect(await give("card", "15.00")).toMatchObject({
    status: 200,
    json: { state: "failed", returned: "15.00" },
  });
  expect(client.sendRefundCalls).toHaveLength(2);
  expect(await view(id)).toMatchObject({
    history: {
      payments: [
        {
          refunds: [
            { state: "completed", appliedAmount: "10.00" },
            { state: "completed", appliedAmount: "15.00", completedAt: expect.any(String) },
          ],
        },
      ],
    },
  });
  expect(await box().says()).toMatchObject({
    alerts: [returnedAlert(id, "15.00")],
    guest: { refunded: "25.00", refundedCash: null, refundDeclined: null },
  });
});

it("raises one alert for the return, which a person marks handled without changing the refund", async () => {
  const { venue } = lunch;
  const { db } = venue;
  const { id, client, box, outside, give } = await paidThroughSumUp();
  outside("25.00");
  await box().cancel();
  expect(await give("card", "25.00")).toMatchObject({ status: 200 });
  const [raised, ...more] = await db.select().from(incidents);
  expect(more).toEqual([]);
  expect((await box().says()).alerts).toEqual([returnedAlert(id, "25.00")]);

  const kept = async () => ({
    refunds: await db.select().from(refunds),
    requests: await db.select().from(invoiceCorrections),
    corrections: await box().corrections(),
    drawers: await db.select().from(drawerOpens),
    jobs: await db.select().from(printJobs),
    guest: (await box().says()).guest,
  });
  const before = await kept();
  const app = new Hono();
  mountAlertsApi(app, { db, registry: alertRegistry, now: () => new Date() }, () => {});
  const { token } = await withTransaction(db, (tx) =>
    startManagementSession(tx, { method: "password", personId: venue.adminId }),
  );
  const handled = await app.request(`/management-api/alerts/incidents/${raised!.id}/handled`, {
    method: "POST",
    headers: { cookie: `${MANAGEMENT_COOKIE}=${token}` },
  });
  expect(handled.status).toBe(204);
  await recoverTenderRefunds(box().deps);
  expect(await db.select().from(incidents)).toMatchObject([
    { id: raised!.id, acknowledgedBy: venue.adminId },
  ]);
  expect((await box().says()).alerts).toEqual([]);
  expect(await give("cash", "25.00")).toMatchObject({
    status: 409,
    json: { code: "tender.refunded_elsewhere" },
  });
  expect(before.guest).toEqual({ refunded: "25.00", refundedCash: null, refundDeclined: null });
  expect(await kept()).toEqual(before);

  expect(await give("card", "25.00")).toMatchObject({ status: 200 });
  expect((await box().says()).alerts).toEqual([returnedAlert(id, "25.00")]);
  expect(await db.select().from(incidents)).toHaveLength(2);
  expect(client.sendRefundCalls).toEqual([]);
});

it("alerts when the order is cancelled after its payment was seen returned", async () => {
  const { venue } = lunch;
  const { id, client, box, outside, giveFive } = await paidThroughSumUp();
  outside("25.00");
  const cancelling = box();
  const press = await giveFive(cancelling);
  const said = {
    status: 200,
    json: {
      parts: [{ state: "failed" }],
      refusal: { code: "tender.refunded_elsewhere", params: { money: "25.00" } },
    },
  };
  expect(await press()).toMatchObject(said);
  expect(await press()).toMatchObject(said);
  expect(await venue.db.select().from(refunds)).toMatchObject([
    { state: "failed", providerStatus: "completed" },
  ]);
  expect((await cancelling.says()).alerts).toEqual([]);
  vi.spyOn(cancelling.sumup, "existingRefundRefs").mockResolvedValueOnce([]);
  vi.spyOn(cancelling.sumup, "lookupCompletedRefunds").mockResolvedValueOnce({ kind: "unknown" });
  client.scriptNextSendRefund({ httpStatus: 409 });
  await cancelling.cancel();
  expect(client.sendRefundCalls).toHaveLength(1);
  expect(await venue.db.select().from(refunds).where(eq(refunds.sendCount, 1))).toMatchObject([
    { state: "failed", providerStatus: null },
  ]);
  expect((await cancelling.says()).alerts).toEqual([returnedAlert(id, "25.00")]);
});

it("keeps an ordinary failure's alert beside another order's return", async () => {
  const returned = await paidThroughSumUp();
  returned.outside("25.00");
  await returned.box().cancel();
  const declined = await paidThroughSumUp();
  declined.client.scriptNextSendRefund({ httpStatus: 409 });
  await declined.box().cancel();
  const { alerts } = await declined.box().says();
  expect(alerts).toHaveLength(2);
  expect(alerts).toContainEqual(returnedAlert(returned.id, "25.00"));
  expect(alerts).toContainEqual(
    expect.objectContaining({
      code: "bill.collection_refund_owed",
      params: expect.objectContaining({ orderId: declined.id, amount: "25.00" }),
    }),
  );
});

it("saves neither the return nor its alert when the alert cannot be saved", async () => {
  const { db } = lunch.venue;
  const { key, box, outside } = await paidThroughSumUp();
  outside("25.00");
  db.run(sql`create trigger refuse_return_alert before insert on incidents
    begin select raise(abort, 'refused'); end`);
  onTestFinished(() => void db.run(sql`drop trigger refuse_return_alert`));
  await cancelGuestCollection(box().deps, ring, key, randomUUID()).catch(() => {});
  await box().settled();
  expect(await db.select().from(refunds)).toMatchObject([
    { state: "pending", providerStatus: null },
  ]);
});

it("does not take cash paid here off what SumUp's app returned", async () => {
  const { id, client, box, outside, give } = await paidThroughSumUp();
  client.scriptNextSendRefund({ httpStatus: 409 });
  await box().cancel();
  expect(await give("cash", "10.00")).toMatchObject({ status: 200 });
  outside("25.00");
  expect(await give("card", "15.00")).toMatchObject({ status: 200 });
  expect(client.sendRefundCalls).toHaveLength(1);
  expect(await box().says()).toMatchObject({
    alerts: [returnedAlert(id, "25.00")],
    guest: { refunded: "25.00", refundedCash: "10.00", refundDeclined: null },
  });
});

it("reserves the original card in full with a linked customer correction before preparation", async () => {
  const id = await place(order(await publish()));
  await pay(id);
  const { cfg, backend, clock } = lunch.venue;
  vi.setSystemTime(new Date(at("12:49").getTime() - 1));
  const reading = clock.now();
  const reserve = () =>
    withTransaction(suite.db, (tx) =>
      reserveGuestCancellation(tx, cfg, { backend, reading }, id, randomUUID()),
    );
  await expect(
    withTransaction(suite.db, async (tx) => {
      await reserveGuestCancellation(tx, cfg, { backend, reading }, id, randomUUID());
      throw new Error("interrupted before commit");
    }),
  ).rejects.toThrow("interrupted before commit");
  expect((await view(id)).cancelUntil).toBe(at("12:49").toISOString());
  const { refund: reserved } = (await reserve())!;
  expect(reserved).toMatchObject({ provider: "sumup", state: "pending", appliedAmount: 2500 });
  expect(await reserve()).toBeNull();
  for (const mode of ["manual", "automatic"] as const)
    expect(
      await withTransaction(suite.db, (tx) => releaseCollection(tx, cfg, id, at("12:49"), mode)),
    ).toBeNull();
  const actor = { source: "customer", deviceId: null, requestedBy: null, authorizedBy: null };
  expect(await suite.db.select().from(refunds)).toMatchObject([
    { ...actor, id: reserved!.id, createdAt: reading.instant.toISOString(), tipAmount: 0 },
  ]);
  const corrections = await suite.db.select().from(invoiceCorrections);
  expect(corrections).toMatchObject([
    { ...actor, originalSaleId: reserved!.saleId, gross: 2500, state: "open" },
  ]);
  expect(await suite.db.select().from(invoiceCorrectionRefunds)).toMatchObject([
    {
      invoiceCorrectionId: corrections[0]!.id,
      tenderRefundId: reserved!.id,
    },
  ]);
  expect(await view(id)).toMatchObject({
    state: "cancelled",
    refunded: null,
    refundedCash: null,
    refundDeclined: null,
    cancelUntil: null,
  });
});

it.each(["voided", "credited"])(
  "refuses guest cancellation after the receipt is %s",
  async (state) => {
    const id = await place(order(await publish()));
    await pay(id);
    const { db } = suite;
    const [sale] = await db.select().from(sales);
    expect((await view(id)).cancelUntil).toBe(at("12:49").toISOString());
    if (state === "voided")
      await db
        .insert(saleVoids)
        .values({ saleId: sale!.id, voidedAt: new Date().toISOString(), reason: "Mistake" });
    else
      await db.insert(sales).values({
        ...sale!,
        id: randomUUID(),
        creditsSaleId: sale!.id,
        invoiceNumber: sale!.invoiceNumber + 1,
        source: "device",
        deviceId: lunch.venue.deviceId,
        operatorId: lunch.venue.operatorId,
        total: -sale!.total,
        workingOrderId: null,
      });
    expect((await view(id)).cancelUntil).toBeNull();
    const key = await withTransaction(db, (tx) => createOrderKey(tx, ring, id));
    const deps = {
      ...lunch.venue,
      admission: testTradingAdmission(),
      refundProviderFor: async () => lunch.venue.card,
    };
    expect(await cancelGuestCollection(deps, ring, key, randomUUID())).toMatchObject({
      status: 409,
      error: { code: "order.cannot_cancel", params: { state: "received" } },
    });
    expect(await db.select().from(refunds)).toEqual([]);
  },
);

it("offers cancellation until preparation is due or staff start early", async () => {
  const version = await publish();
  const id = await place(order(version));
  const early = await place(order(version));
  const immediate = order(version);
  immediate.collection.at = null;
  const now = await place(immediate);
  await pay(now);
  const tryCancel = (orderId: string) =>
    withTransaction(suite.db, (tx) =>
      reserveGuestCancellation(
        tx,
        lunch.venue.cfg,
        { backend: lunch.venue.backend, reading: lunch.venue.clock.now() },
        orderId,
        randomUUID(),
      ),
    );
  expect(await tryCancel(id)).toBeNull();
  expect(await tryCancel(now)).toBeNull();
  expect((await view(now)).cancelUntil).toBeNull();
  await pay(id);
  await pay(early);
  const deps = {
    ...lunch.venue,
    admission: testTradingAdmission(),
    refundProviderFor: async () => lunch.venue.card,
  };
  const cancel = async (target: string) =>
    cancelGuestCollection(
      deps,
      ring,
      await withTransaction(suite.db, (tx) => createOrderKey(tx, ring, target)),
      randomUUID(),
    );
  deps.admission.requireRestart();
  await expect(cancel(id)).rejects.toMatchObject({ code: "venue.time_zone_not_ready" });
  deps.admission.admit();
  deps.backend = gateSeatOnStartClock(lunch.venue.backend, () => true);
  await expect(cancel(id)).rejects.toMatchObject({ code: "clock.unconfirmed" });
  deps.backend = lunch.venue.backend;
  const cutoff = at("12:49");
  vi.setSystemTime(new Date(cutoff.getTime() - 1));
  expect((await view(id)).cancelUntil).toBe(cutoff.toISOString());
  expect((await view(early)).cancelUntil).toBe(cutoff.toISOString());
  await withTransaction(suite.db, (tx) =>
    releaseCollection(tx, lunch.venue.cfg, early, new Date(), "manual"),
  );
  expect((await view(early)).cancelUntil).toBeNull();
  expect(await tryCancel(early)).toBeNull();
  const expectRefusal = async (target: string) =>
    expect(await cancel(target)).toMatchObject({
      status: 409,
      error: { code: "order.cannot_cancel", params: { state: (await view(target)).state } },
    });
  await expectRefusal(early);
  await expectRefusal(now);
  vi.setSystemTime(cutoff);
  expect(await tryCancel(id)).toBeNull();
  expect((await view(id)).cancelUntil).toBeNull();
  await expectRefusal(id);
  expect(await suite.db.select().from(refunds)).toEqual([]);
});

it("gives each order the state it is in now, also when its send is repeated", async () => {
  const change = (values: Partial<typeof workingOrders.$inferInsert>) => (id: string) =>
    suite.db.update(workingOrders).set(values).where(eq(workingOrders.id, id));
  const capture = async (id: string) => {
    await pay(id, "25.00", "pending");
    const captured = { state: "captured", externalRef: randomUUID() } as const;
    await suite.db.update(payments).set(captured).where(eq(payments.workingOrderId, id));
  };
  const cancel = async (id: string) => {
    await pay(id);
    const { orderId } = collectionSchedule;
    await suite.db.update(collectionSchedule).set({ cancelledAt: one }).where(eq(orderId, id));
  };
  const unpaid = { number: null, paid: "0.00" };
  const waiting = { state: "waiting_for_payment", ...unpaid };
  const received = {
    state: "received",
    number: expect.any(Number),
    paid: "25.00",
    payBy: null,
    history: {
      timeZone: expect.any(String),
      tips: "0.00",
      payments: [
        {
          state: "received",
          method: "card",
          applied: "25.00",
          tip: "0.00",
          refunds: [],
          createdAt: expect.any(String),
          receivedAt: expect.any(String),
        },
      ],
    },
  };
  const expired = { state: "expired", ...unpaid, payBy: null };
  const payBy = at("12:40").toISOString();
  const states: [string, string, (id: string) => Promise<unknown>, object][] = [
    ["unpaid", "12:39", async () => {}, { ...waiting, payBy }],
    ["paid", "12:50", (id) => pay(id), { ...received, progress: "received" }],
    ["past its deadline, before the sweep", "12:40", async () => {}, expired],
    ["swept", "12:40", change({ status: "abandoned" }), expired],
    ["dropped early", "12:39", change({ status: "abandoned" }), { ...expired, state: "cancelled" }],
    ["clock unconfirmed", "12:50", change({ trustedOpenedAt: null }), { ...waiting, payBy: null }],
    ["unanswered copy", "12:50", change({ beforeRestore: true }), { ...waiting, payBy: null }],
    ["captured, no receipt yet", "12:50", capture, { ...waiting, payBy }],
    ["cancelled", "12:50", cancel, { ...received, state: "cancelled" }],
  ];
  const version = await publish();
  for (const [name, time, arrange, expected] of states) {
    vi.setSystemTime(at("12:30"));
    const body = order(version);
    await arrange(await place(body));
    vi.setSystemTime(at(time));
    const shown = await view(await place(body));
    expect.soft(shown, name).toEqual({
      departmentId: lunch.departmentId,
      version: 1,
      at: at(time).toISOString(),
      readyAt: one,
      language: "ca",
      dishes: [{ name: customerNameOf("Steak"), choices: [], quantity: 1, price: "25.00" }],
      total: "25.00",
      cancelUntil: null,
      refunded: null,
      refundedCash: null,
      refundDeclined: null,
      payment: null,
      venue: { name: "Main room", address: "Calle Mayor 1, 28013 Madrid" },
      ...expected,
    });
    expect.soft(JSON.stringify(shown), name).not.toMatch(/Sam|example\.org/);
  }
});

function releaseAtPreparationTime(id: string) {
  vi.setSystemTime(at("12:49"));
  return withTransaction(suite.db, (tx) => releaseCollection(tx, lunch.venue.cfg, id, new Date()));
}

it.each([
  [one, one, false],
  [one, one, true],
  [null, at("12:41").toISOString(), false],
  [null, at("12:41").toISOString(), true],
])(
  "marks a no-preparation collection (%s) ready at %s or collected on early handover (%s)",
  async (requested, promised, earlyHandover) => {
    const row = { kind: "product", productId: await productOf("Steak") } as const;
    await withTransaction(suite.db, (tx) =>
      setRoutingCell(tx, { row, zoneId: lunch.zoneId }, { kind: "no_preparation" }),
    );
    const id = await place(order(await publish(), [steak()], "25.00", requested));
    await pay(id);
    expect(await view(id)).toMatchObject({
      state: "received",
      progress: "received",
      readyAt: promised,
    });
    if (requested) await releaseAtPreparationTime(id);
    vi.setSystemTime(new Date(Date.parse(promised) - 1));
    expect(await view(id)).toMatchObject({ progress: "received" });
    if (earlyHandover)
      await suite.db
        .update(workingOrders)
        .set({ collectedAt: new Date().toISOString() })
        .where(eq(workingOrders.id, id));
    else vi.setSystemTime(new Date(promised));
    expect(await view(id)).toMatchObject({
      state: "received",
      progress: earlyHandover ? "collected" : "ready",
    });
  },
);

it("tracks the kitchen from Start until the last dish is ready and through handover", async () => {
  const db = suite.db;
  const id = await place(order(await publish(), [steak(), { ...steak(), key: "second" }], "50.00"));
  await pay(id, "50.00");
  const lines = await db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, id));
  expect(lines).toHaveLength(2);
  const first = eq(ticketItems.workingOrderLineId, lines[0]!.id);
  expect(await view(id)).toMatchObject({ state: "received", progress: "received" });
  await releaseAtPreparationTime(id);
  vi.setSystemTime(at("13:01"));
  expect(await view(id)).toMatchObject({ progress: "received" });
  vi.setSystemTime(at("12:50"));
  await db.update(ticketItems).set({ state: "preparing" }).where(first);
  expect(await view(id)).toMatchObject({ progress: "preparing" });
  await db.update(ticketItems).set({ state: "ready", readyAt: one }).where(first);
  expect(await view(id)).toMatchObject({ progress: "preparing" });
  await db
    .update(ticketItems)
    .set({ state: "ready", readyAt: one })
    .where(eq(ticketItems.workingOrderLineId, lines[1]!.id));
  expect(await view(id)).toMatchObject({ progress: "ready" });
  await db.update(workingOrders).set({ collectedAt: one }).where(eq(workingOrders.id, id));
  expect(await view(id)).toMatchObject({ state: "received", progress: "collected" });
});

it("lists dishes and set menus with their choices, adding up to the total", async () => {
  const body = await withTransaction(suite.db, async (tx) => {
    const beer = await productOf("Small beer");
    const items = [{ productId: beer, maxQuantity: 2, price: "1.50" }];
    const extraList = { name: "Sides", minPicks: 0, maxPicks: 2, items };
    const sides = await createExtraList(tx, extraList, "es");
    const labels = [{ name: "Rare", customerName: { es: "Pink" }, available: true }];
    const names = { name: "Doneness", customerName: { es: "Cooked" } };
    const optionList = { ...names, defaultLabelId: null, active: true, labels };
    const doneness = await createOptionList(tx, optionList, "es");
    await writeProductModifiers(tx, await productOf("Steak"), [
      { kind: "options", id: doneness.id },
      { kind: "extras", id: sides.id },
    ]);
    const set = await setMenuOnFullMenu(tx, lunch.menuId, await productOf(TORTE));
    await updateMenuDetails(tx, set.menuId, { names: { es: "Lunch deal" } });
    const extras = [{ listId: sides.id, picks: [{ productId: beer, quantity: 2 }] }];
    const options = [{ listId: doneness.id, labelId: doneness.labels[0]!.id }];
    const picks = [pick(set.menuItemId)];
    const deal = { key: "set", kind: "set_menu", setMenuId: set.menuId, picks };
    const version = await publishWorkingMenu(tx, lunch.menuId);
    return order(version, [{ ...steak(2), options, extras }, deal], "70.00");
  });
  const id = await place(body);
  const { readFindBills } = await import("./find-bill-bills.js");
  const { parseBillsQuery } = await import("./find-bill-query.js");
  const preview = await withTransaction(suite.db, async (tx) => {
    const mark = (beforeRestore: boolean) =>
      tx.update(workingOrders).set({ beforeRestore }).where(eq(workingOrders.id, id));
    await mark(true);
    const query = parseBillsQuery(new URLSearchParams("counter=true"));
    const page = await readFindBills(tx, query, undefined, new Date(), false, true);
    await mark(false);
    return page.rows.find((row) => row.workingOrderId === id)?.copiedCollection?.items;
  });
  expect(preview).toMatchObject([
    {
      name: "Steak",
      quantity: "2",
      extras: [{ name: "Doneness: Rare" }, { name: formatNameWithQuantity("2", "Small beer") }],
    },
    { extras: [{ name: "Torte" }] },
  ]);
  const choices = ["Pink", formatNameWithQuantity("2", customerNameOf("Small beer"))];
  const dishes = [
    { name: customerNameOf("Steak"), choices, quantity: 2, price: "56.00" },
    {
      name: "Lunch deal",
      choices: [formatNameWithQuantity("1", customerNameOf(TORTE), "", true)],
      quantity: 1,
      price: "14.00",
    },
  ];
  expect(await view(id)).toMatchObject({ dishes, total: "70.00" });
  await pay(id, "70.00");
  expect(await view(id)).toMatchObject({ state: "received", dishes, total: "70.00" });
  const other = await place({ ...body, submissionId: randomUUID() });
  const { cancelPortions } = await import("./order-portions.js");
  const { deleteDishes } = await import("./working-order-removal.js");
  await withTransaction(suite.db, async (tx) => {
    const [first] = await tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, other))
      .orderBy(workingOrderLines.lineNo);
    const lineId = first!.id;
    const { operatorId } = lunch.venue;
    await cancelPortions(
      tx,
      other,
      [lineId],
      operatorId,
      new Map([[lineId, { voidedQuantity: 1000 }]]),
    );
    await deleteDishes(tx, other, [{ id: lineId, started: false }], operatorId);
  });
  expect(await view(other)).toMatchObject({
    dishes: [{ ...dishes[0], quantity: 1, price: "28.00" }, dishes[1]],
    cancelledDishes: [{ name: customerNameOf("Steak"), choices, quantity: 1, price: "0.00" }],
  });
});

it("counts a dish taken off a reopened collection only once", async () => {
  const { reopenInPlace } = await import("./testing/split-after-print-fixture.js");
  const { cancelItemForTest } = await import("./testing/cancel-line.js");
  const id = await place(order(await publish(), [steak(2)], "50.00"));
  await pay(id, "50.00");
  const { venue } = lunch;
  const reply = await reopenInPlace(venue, id);
  expect(reply.status, JSON.stringify(reply.json)).toBe(200);
  await withTransaction(suite.db, (tx) =>
    cancelItemForTest(tx, venue.cfg, id, 1, undefined, venue.adminId),
  );
  expect(await view(id)).toMatchObject({
    dishes: [{ quantity: 1, price: "25.00" }],
    cancelledDishes: [{ quantity: 1, price: "0.00" }],
  });
});

const inEach = (text: string, en = `${text} en`) => ({ es: `${text} es`, ca: `${text} ca`, en });
const rename = async (tx: Transaction, name: string, text: string, en?: string) =>
  updateProduct(tx, await productOf(name), { customerName: inEach(text, en) });
const doneness = (rare: string, english?: string) => ({
  ...{ name: "Doneness", customerName: null, defaultLabelId: null, active: true },
  labels: [
    { name: rare, customerName: inEach("Pink", english), available: true },
    { name: "Well done", customerName: inEach("Brown", english), available: true },
  ],
});
type Text = Record<string, string>;
async function largeOf(tx: Transaction, name: string, customerName: Text, unitPrice: string) {
  const large = { name: "Large", customerName, kitchenName: null, image: null };
  const sizes = [{ ...large, unitPrice, available: true }];
  return (await setProductVariants(tx, await productOf(name), sizes, "es"))[0]!.id;
}
type Options = { kind: "options"; id: string }[];
/** Two beers from one list per price, all offered with the steak. */
async function extrasOf(tx: Transaction, beer: string, prices: string[], options: Options = []) {
  const lists: { kind: "extras"; id: string }[] = [];
  for (const price of prices) {
    const items = [{ productId: beer, maxQuantity: 2, price }];
    const list = { name: `Beer at ${price}`, minPicks: 0, maxPicks: 2, items };
    lists.push({ kind: "extras", id: (await createExtraList(tx, list, "es")).id });
  }
  await writeProductModifiers(tx, await productOf("Steak"), [...options, ...lists]);
  return lists.map(({ id }) => ({ listId: id, picks: [{ productId: beer, quantity: 2 }] }));
}
const two = (name: string) => formatNameWithQuantity("2", name);
const dish = (name: string, quantity = 1) => ({
  ...{ ...steak(quantity), key: name },
  ...pick(lunch.venue.offerFor(name)),
});
async function translatedMenu(tx: Transaction, english?: string) {
  await rename(tx, "Small beer", "Beer");
  await rename(tx, "Steak", "Steak");
  await rename(tx, TORTE, "Cake", english);
  const cooked = await createOptionList(tx, doneness("Rare", english), "es");
  const beer = await productOf("Small beer");
  const beers = await extrasOf(tx, beer, ["1.50"], [{ kind: "options", id: cooked.id }]);
  const set = await setMenuOnFullMenu(tx, lunch.menuId, await productOf(TORTE));
  await updateMenuDetails(tx, set.menuId, { names: inEach("Deal") });
  const answer = (label: number) => [{ listId: cooked.id, labelId: cooked.labels[label]!.id }];
  const deal = (menuItemId = set.menuItemId) => ({
    ...{ key: "set", kind: "set_menu", setMenuId: set.menuId, picks: [pick(menuItemId)] },
  });
  return { set, cooked, answer, beers, deal };
}

it("names a dish, variant, answer, extra and set menu in the guest's language, from the menu it was ordered on", async () => {
  const { body, cooked } = await withTransaction(suite.db, async (tx) => {
    const { cooked, answer, beers, deal } = await translatedMenu(tx);
    const variantId = await largeOf(tx, "Steak", inEach("Big"), "25.00");
    const version = await publishWorkingMenu(tx, lunch.menuId);
    const choices = { variantId, options: answer(0), extras: beers };
    return { body: order(version, [{ ...steak(2), ...choices }, deal()], "70.00"), cooked };
  });
  const id = await place(body);
  const dishes = (language: string) => [
    {
      name: `Steak ${language} (Big ${language})`,
      choices: [`Pink ${language}`, two(`Beer ${language}`)],
      quantity: 2,
      price: "56.00",
    },
    {
      name: `Deal ${language}`,
      choices: [formatNameWithQuantity("1", `Cake ${language}`, "", true)],
      quantity: 1,
      price: "14.00",
    },
  ];
  const shown = async () => {
    const seen: object[] = [];
    for (const asked of ["en-GB,es;q=0.5", "ca", "fr", undefined])
      seen.push((await view(id, asked)).dishes);
    return seen;
  };
  const expected = ["en", "ca", "es", "es"].map(dishes);
  expect.soft(await shown(), "as ordered").toEqual(expected);
  const later = await withTransaction(suite.db, async (tx) => {
    await rename(tx, "Steak", "Sirloin");
    await updateOptionList(tx, cooked.id, doneness("Blue"), "es");
    const { sectionId, childSectionId } = sectionMembers;
    const root = eq(sectionId, await requireMenuRoot(tx, lunch.menuId));
    await tx.delete(sectionMembers).where(and(root, isNotNull(childSectionId)));
    return publishWorkingMenu(tx, lunch.menuId);
  });
  vi.setSystemTime(at("20:30"));
  expect.soft(await shown(), "published again and closed").toEqual(expected);
  // Moved, because an order's own version always holds what was ordered.
  const move = suite.db.update(workingOrderLines).set({ menuVersionId: later });
  await move.where(isNotNull(workingOrderLines.menuVersionId));
  const [sirloin, deal] = (await view(id, "en")).dishes;
  expect(sirloin).toMatchObject({
    name: "Sirloin en (Big en)",
    choices: ["Pink es", two("Beer en")],
  });
  expect(deal).toMatchObject({
    name: "Deal en",
    choices: [formatNameWithQuantity("1", "Cake es", "", true)],
  });
});

it("keeps apart what differs under one English name, and names a dish made into a set menu", async () => {
  const { version, answer, beers, deal, octopus } = await withTransaction(suite.db, async (tx) => {
    const made = await translatedMenu(tx, "Same");
    for (const name of ["House salad", "Croquettes", "Octopus"])
      await rename(tx, name, name, "Same");
    const productId = await productOf("Octopus");
    const { courseId } = made.set;
    await tx.update(products).set({ courseId }).where(eq(products.id, productId));
    await addSetMenuDishes(tx, made.set.menuId, [{ productId, excludedVariantIds: [] }]);
    const offered = await tx.select().from(menuItems).where(eq(menuItems.menuId, made.set.menuId));
    const octopus = offered.find((item) => item.productId === productId)!.id;
    return { ...made, octopus, version: await publishWorkingMenu(tx, lunch.menuId) };
  });
  const { cfg } = lunch.venue;
  const area = { zoneId: lunch.zoneId, now: () => new Date(), collection: { ring } };
  const menu = createPublicMenuView(suite.db, cfg.locale, area, cfg);
  onTestFinished(menu.close);
  const names = async (total: string, ...dishes: object[]) => {
    const { send, order: read } = menu.ordering!.collection!;
    const keyed = dishes.map((dish, key) => ({ ...dish, key: `${key}` }));
    const sent = await send(order(version, keyed, total), () => true, "en");
    if (!("order" in sent)) throw new Error(JSON.stringify(sent));
    expect(await read(sent.orderKey, "en")).toEqual({ order: sent.order });
    return sent.order.dishes.map((d) => [d.quantity, d.name, ...d.choices].join(", "));
  };
  const [rare, well] = [0, 1].map((label) => ({ ...steak(), options: answer(label) }));
  const salads = [dish("House salad", 3), dish("Croquettes")];
  expect.soft(await names("46.00", ...salads)).toEqual(["3, Same", "1, Same"]);
  const steaks = [rare!, rare!, well!, { ...rare!, extras: beers }];
  const cooked = ["2, Steak en, Same", "1, Steak en, Same", `1, Steak en, Same, ${two("Beer en")}`];
  expect.soft(await names("103.00", ...steaks)).toEqual(cooked);
  const deals = ["2, Deal en, Same\u00a0×\u00a01", "1, Deal en, Same\u00a0×\u00a01"];
  expect.soft(await names("42.00", deal(), deal(octopus), deal())).toEqual(deals);
  expect.soft(await names("14.00", dish(TORTE))).toEqual(["1, Deal en, Same\u00a0×\u00a01"]);
});

it("keeps the saved name of each half and extra with no text in the guest's or the new default language", async () => {
  const body = await withTransaction(suite.db, async (tx) => {
    const sized = async (name: string, customerName: Text, large: Text) => {
      await updateProduct(tx, await productOf(name), { customerName });
      return { ...dish(name), variantId: await largeOf(tx, name, large, "10.00") };
    };
    const beer = await productOf("Small beer");
    await updateProduct(tx, beer, { customerName: { es: "Beer es" } });
    const extras = await extrasOf(tx, beer, ["1.50"]);
    const steaks = { ...(await sized("Steak", { es: "Steak es" }, { en: "Big en" })), extras };
    const croquettes = await sized("Croquettes", { en: "Croquettes en" }, { es: "Big es" });
    return order(await publishWorkingMenu(tx, lunch.menuId), [steaks, croquettes], "23.00");
  });
  const id = await place(body);
  const languages = { defaultLanguage: "ca", languages: ["es", "ca", "en"] };
  await withTransaction(suite.db, (tx) => writeContentLanguages(tx, languages));
  expect((await view(id, "en")).dishes).toMatchObject([
    { name: "Steak es (Big en)", choices: [two("Beer es")] },
    { name: "Croquettes en (Big es)" },
  ]);
});

it("names both halves of an extra, kept apart for the guest but not for staff when picked from two lists at different prices", async () => {
  const body = await withTransaction(suite.db, async (tx) => {
    await rename(tx, "Small beer", "Beer");
    const large = await largeOf(tx, "Small beer", inEach("Big"), "2.00");
    const beers = await extrasOf(tx, large, ["1.50", "2.50"]);
    const dishes = beers.map((beer, key) => ({ ...steak(), key: `${key}`, extras: [beer] }));
    return order(await publishWorkingMenu(tx, lunch.menuId), dishes, "58.00");
  });
  const beer = { choices: [two("Beer en (Big en)")], quantity: 1 };
  const id = await place(body);
  expect((await view(id, "en")).dishes).toMatchObject([
    { ...beer, price: "28.00" },
    { ...beer, price: "30.00" },
  ]);
  const preview = await withTransaction(suite.db, (tx) => collectionPreview(tx, id));
  expect(preview).toMatchObject([{ quantity: "2" }]);
});

it("previews measured dishes and extras for staff with each amount, unit and code apart from its name", async () => {
  const body = await withTransaction(suite.db, async (tx) => {
    await rename(tx, "Small beer", "Beer");
    const extras = await extrasOf(tx, await productOf("Small beer"), ["1.50"]);
    const dishes = [
      steak(),
      { ...steak(), key: "extra", extras },
      { ...steak(2), key: "two", extras },
    ];
    return order(await publishWorkingMenu(tx, lunch.menuId), dishes, "109.00");
  });
  const id = await place(body);
  const unit = { unitName: { es: "kg" }, hardwareUnit: "kg" as const };
  const preview = await withTransaction(suite.db, async (tx) => {
    const lines = await tx
      .select({ id: workingOrderLines.id, parentLineId: workingOrderLines.parentLineId })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, id))
      .orderBy(workingOrderLines.lineNo);
    const weighed = lines.filter((line) => line.parentLineId === null).slice(0, 2);
    for (const { id, parentLineId } of lines) {
      if (parentLineId === null && !weighed.some((line) => line.id === id)) continue;
      const quantity = parentLineId === null ? 200 : 50;
      await tx
        .update(workingOrderLines)
        .set({ ...unit, quantity, soldInEach: false, countAsPortions: false })
        .where(eq(workingOrderLines.id, id));
    }
    return collectionPreview(tx, id);
  });
  const beer = { name: "Small beer", ...unit };
  expect(preview).toEqual([
    { name: "Steak", quantity: "0.2", ...unit, note: null, extras: [] },
    {
      name: "Steak",
      quantity: "0.2",
      ...unit,
      note: null,
      extras: [{ ...beer, quantity: "0.010" }],
    },
    { name: "Steak", quantity: "2", note: null, extras: [{ ...beer, quantity: "0.10" }] },
  ]);
});

it("emails a receipt at the takeaway rate, where eating in pays 10%, and in the guest's language", async () => {
  await suite.db.update(departments).set({ dining: "eat_in" });
  const steakId = await productOf("Steak");
  await withTransaction(suite.db, (tx) => setTakeawayVatRate(tx, steakId, "21.00"));
  const version = await publish();
  const { cfg, backend } = lunch.venue;
  const emailed = async (change?: Partial<typeof workingOrders.$inferInsert>) => {
    const id = await place(order(version));
    if (change) await suite.db.update(workingOrders).set(change).where(eq(workingOrders.id, id));
    expect(await pay(id)).toEqual({ state: "paid" });
    const [sale] = await suite.db.select().from(sales).where(eq(sales.workingOrderId, id));
    return withTransaction(suite.db, (tx) => readReceiptEmailDocument(backend, tx, cfg, sale!.id));
  };
  expect(await emailed()).toMatchObject({
    invoiceLocale: "ca-ES",
    result: { total: "25.00", vatBreakdown: [{ rate: "21.00", base: "20.66", tax: "4.34" }] },
  });
  const [vat] = (await emailed({ dining: "eat_in" })).result.vatBreakdown;
  expect(vat!.rate).toBe("10.00");
});

it("answers a sent order, and its repeat, with the same key and the order as it is now", async () => {
  const { cfg } = lunch.venue;
  const { zoneId } = lunch;
  const area = { zoneId, now: () => new Date(), collection: { ring } };
  const menu = createPublicMenuView(suite.db, cfg.locale, area, cfg);
  onTestFinished(menu.close);
  const { send, check } = menu.ordering!.collection!;
  const body = order(await publish());
  expect(await check(body)).toMatchObject({ total: "25.00", differences: [] });
  const first = await send(body, () => true, undefined);
  const waiting = { state: "waiting_for_payment", total: "25.00", payment: null };
  expect(first).toEqual({ orderKey: expect.any(String), order: expect.objectContaining(waiting) });
  vi.setSystemTime(at("12:41"));
  const expired = expect.objectContaining({ state: "expired" });
  expect(await send(body, () => true, undefined)).toEqual({ ...first, order: expired });
  const stopped = await send(order(body.menuVersionId), () => false, undefined);
  expect(stopped).toMatchObject({ status: 503 });
});

it("says what can be collected before opening, open, closed and off, in one read for every phone", async () => {
  const [department] = await suite.db.select().from(departments);
  const venue = { name: "Main room", address: "Calle Mayor 1, 28013 Madrid", phone: "922 123 456" };
  await seedDepartmentReceipt(suite.db, department!.id, { phone: venue.phone });
  const { menuId, period } = lunch;
  const image = await samplePreparedImage({ width: 24 });
  const [noon, evening, soup] = await withTransaction(suite.db, async (tx) => {
    const { id } = await createMenu(tx, { name: "Evening" });
    const [{ categoryId }] = await tx.select().from(products);
    const dish = { categoryId, name: "Soup", pricingUnit: "each", unitPrice: "6.00" } as const;
    const photo = await uploadImage(tx, { image, names: { es: "Soup" } });
    const soup = await createProduct(tx, { ...dish, image: photo.image.filename });
    await saveCustomerMenuOnlineSettings(tx, id, {
      enabled: false,
      address: null,
      photos: "small",
      styleId: null,
    });
    await addProductToMenu(tx, { menuId: id, productId: soup.id });
    await updateProduct(tx, soup.id, { available: false });
    const later = await saveMenuPeriod(tx, department!.id, {
      name: "Evening",
      menuId: (await createMenu(tx, { name: "Dining room" })).id,
      onlineMenu: { menuId: id },
      staffMenuIds: [],
      lastOrders: [{ kind: "no_preparation", minutes: -75 }],
    });
    // Its 19:00 is too late for the only dish.
    const row = { kind: "product", productId: soup.id } as const;
    await setRoutingCell(tx, { row, zoneId: lunch.zoneId }, { kind: "no_preparation" });
    const slots = [
      { periodId: period.id, startsAt: "12:00", endsAt: "15:00" },
      { periodId: later.id, startsAt: "18:00", endsAt: "20:00" },
    ];
    const week = Array.from({ length: 7 }, (_, weekday) => ({ weekday, slots }));
    const saved = await readBusinessDayScheduleRevision(tx);
    await replaceMenuWeek(tx, department!.id, week, new Date(), saved);
    return [await publishWorkingMenu(tx, menuId), await publishWorkingMenu(tx, id), soup.id];
  });
  const live = collectionLive(suite.db, lunch.venue.cfg.locale, () => new Date());
  const reads = vi.spyOn(suite.db, "withReadTransaction");
  onTestFinished(() => {
    reads.mockRestore();
  });
  const time = (wanted: string, menuVersionId = noon) => ({
    at: at(wanted).toISOString(),
    menuVersionId,
  });
  const later = [time("13:00"), time("14:00"), time("18:11", evening)];
  const [lunchMenu, eveningMenu] = [noon, evening].map((menuVersionId) => ({
    menuVersionId,
    names: expect.any(Object),
  }));
  const both = {
    ordering: { state: "open" },
    menus: [lunchMenu, eveningMenu],
    menuVersionId: noon,
    soldOut: { products: [soup], optionLabels: [] },
  };
  const none = { now: null, times: [], soldOut: { products: [], optionLabels: [] } };
  const closed = { menus: [lunchMenu], menuVersionId: noon, ...none };
  const opensAt = "2026-10-06T10:00:00.000Z";
  const now = { readyAt: at("12:41").toISOString(), menuVersionId: noon };
  const states: [string, object][] = [
    ["08:00", { ...both, now: null, times: [time("12:11"), ...later] }],
    ["12:30", { ...both, now, times: later }],
    ["20:30", { ...closed, ordering: { state: "closed", opensAt } }],
  ];
  for (const [clock, expected] of states) {
    vi.setSystemTime(at(clock));
    const [one, two] = await Promise.all([live(), live()]);
    expect.soft(two, clock).toBe(one);
    if (Array.isArray(one)) throw new Error("Expected one counter");
    expect.soft(one.menus[0]?.names.es).toBe("Test offers");
    expect.soft(one, clock).toEqual({
      departmentId: lunch.departmentId,
      departmentName: department!.name,
      departmentAddress: undefined,
      version: 1,
      at: at(clock).toISOString(),
      timeZone: "Europe/Madrid",
      currency: "EUR",
      venue,
      languages: ["es", "ca", "en"],
      defaultLanguage: "es",
      ...expected,
    });
  }
  expect(reads).toHaveBeenCalledTimes(3);
  const host = createPublicMenuView(
    suite.db,
    lunch.venue.cfg.locale,
    { zoneId: lunch.zoneId, now: () => new Date(), collection: { ring } },
    lunch.venue.cfg,
  );
  onTestFinished(() => host.close());
  const menu = host.ordering!.menu;
  vi.setSystemTime(at("12:30"));
  expect((await menu(noon, "en"))?.menu.ordering?.edition).toBe(noon);
  const eveningView = await menu(evening, "en");
  expect(eveningView?.menu.ordering?.edition).toBe(evening);
  const photo = Object.values(eveningView!.photoUrls)[0]!.list;
  const cold = createPublicMenuView(
    suite.db,
    lunch.venue.cfg.locale,
    { zoneId: lunch.zoneId, now: () => new Date(), collection: { ring } },
    lunch.venue.cfg,
  );
  onTestFinished(cold.close);
  expect(await cold.readPhoto(photo)).not.toBeNull();
  expect((await menu(undefined, undefined, true))?.menu.ordering?.edition).toBe(noon);
  vi.setSystemTime(at("20:30"));
  expect(await menu(evening, "en")).toBeUndefined();
  expect((await menu(undefined, undefined, true))?.menu.ordering?.edition).toBe(noon);
  await settings(false);
  const ordering = { state: "off", opensAt: null };
  const { phone } = venue;
  expect(await live()).toMatchObject({ ...closed, ordering, venue: { phone } });
  await suite.db.update(floorZones).set({ active: false }).where(eq(floorZones.id, lunch.zoneId));
  const empty = { menus: [], menuVersionId: null, ...none };
  expect(await live()).toMatchObject({ ...empty, ordering, venue: { phone: null } });
  expect((await menu(undefined, "en", true))?.menu.language).toBe("en");
  expect((await menu(undefined, undefined, true))?.menu).toMatchObject({
    members: [],
    ordering: expect.any(Object),
  });
});

it("keeps two 200 g cuts separate when the same collection order is sent again", async () => {
  const id = await productOf("Steak");
  await withTransaction(suite.db, async (tx) => {
    const [kg] = await tx.select().from(units).where(eq(units.seedKey, "kg"));
    await updateProduct(tx, id, { unitId: kg!.id });
  });
  const body = order(await publish(), [steak(0.2), { ...steak(0.2), key: "second" }], "10.00");
  const orderId = await place(body);
  expect(await place(body)).toBe(orderId);
  const cut = {
    name: customerNameOf("Steak"),
    quantity: 0.2,
    unit: "kg",
    hardwareUnit: "kg",
    price: "5.00",
  };
  expect(await view(orderId)).toMatchObject({ dishes: [cut, cut], total: "10.00" });
  await withTransaction(suite.db, (tx) =>
    writeContentLanguages(tx, { defaultLanguage: "ca", languages: ["es", "ca", "en"] }),
  );
  await suite.db
    .update(workingOrderLines)
    .set({ unitName: { es: "First", en: "Second" } })
    .where(eq(workingOrderLines.workingOrderId, orderId));
  expect((await view(orderId, "en")).dishes[0]?.unit).toBe("Second");
});

it.each([false, true])(
  "names counters sharing a kitchen even after switch-off (%s)",
  async (disabled) => {
    const { db } = suite;
    const { venue } = lunch;
    const printer = await receiptPrinter(venue);
    await chooseVenuePrinters(venue, { receiptPrinterId: printer.id, invoicePrinterId: null });
    const station = await withTransaction(db, async (tx) => {
      const station = await createStation(tx, { name: "Kitchen", isDefault: true });
      await attachPrinterToStation(tx, { stationId: station.id, printerId: printer.id });
      return station;
    });
    const version = await publish();
    const deli = await addDeli(db, lunch);
    const buy = async (departmentId: string) => {
      const id = await place(order(version, [steak()], "25.00", one, departmentId));
      await pay(id);
      return id;
    };
    const first = await buy(lunch.departmentId);
    const second = await buy(deli.departmentId);
    const name = "Main room";
    await withTransaction(db, async (tx) => {
      const walkIn = randomUUID();
      await createOpenOrder(tx, venue.cfg, walkIn, [], null, { zoneId: lunch.zoneId });
      expect((await readOrderHeader(tx, walkIn)).tableLabel).toBeNull();
      await updateDepartment(tx, deli.departmentId, { name: "Bakery" });
      if (disabled) {
        const { revision, doc } = await readSettings(tx, COLLECTION_SETTINGS);
        await saveSettings(tx, COLLECTION_SETTINGS, {
          personId: null,
          expectedRevision: revision,
          doc: { ...doc, [deli.departmentId]: { ...doc[deli.departmentId]!, enabled: false } },
        });
      }
      vi.setSystemTime(at("12:50"));
      for (const id of [first, second]) await releaseCollection(tx, venue.cfg, id, new Date());
      const queue = await listStationQueue(tx, station.id);
      const pass = await readPassRows(tx, sql`1 = 1`, Date.now());
      await enqueueOrderKitchenNoteChange(tx, venue.cfg, [first, second], {
        before: null,
        after: "Together",
      });
      const jobs = await tx.select().from(printJobs).where(eq(printJobs.printerId, printer.id));
      for (const [id, label] of [
        [first, disabled ? null : name],
        [second, "Deli"],
      ] as const) {
        const group = queue.find((row) => row.orderId === id)!;
        expect.soft(group.label).toBe(label);
        expect
          .soft(pass.find((row) => row.orderId === id)!.order.billName)
          .toBe(label ?? undefined);
        const number = String(group.orderNumber);
        const bag = jobs.find((job) => job.id === id)!;
        const papers = jobs.filter(
          (job) =>
            job.printoutKind !== "collection_ticket" &&
            printedLines(job.payload).some((line) => line.includes(" " + number + " ")),
        );
        expect(papers).toHaveLength(2);
        const copy = renderSavedPrintJobDocument(bag.reprintDocument, {
          paperWidth: "58mm",
          resolution: "203dpi",
        })!;
        for (const bytes of [bag.payload, copy, ...papers.map((job) => job.payload)]) {
          const words = printedLines(bytes).join(" ");
          if (label) expect.soft(words).toContain(label);
          else expect.soft(words).not.toContain(name);
          expect.soft(words).not.toContain("Deli counter");
        }
      }
    });
  },
);
