import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { createAdjustmentReason, listAdjustmentReasons } from "@waitron/adjustments";
import { loadKeyRing, putCredential } from "@waitron/credentials";
import {
  refunds,
  captureError,
  deviceProfiles,
  devices,
  sales,
  taxpayer,
  tenders,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { correctionReasonFor } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import type { FiscalBackend, SaleForFiscalRecord } from "@waitron/fiscal";
import { startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  failAttempting,
  insertInitiated,
  recordHold,
  type CardProviderContribution,
} from "@waitron/payments";
import { createStripeCardProvider, type MakeStripe } from "@waitron/payments-stripe";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import {
  AppError,
  decimal,
  deviceOrigin,
  jobOrigin,
  saleId as brandSaleId,
  workingOrderId as brandWorkingOrderId,
} from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { mountPaymentsApi } from "./payments-api.js";
import { startClockState } from "./start-clock-check.js";
import { gateSeatOnStartClock, startClockGateHolds } from "./start-clock-gate.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { attestBillCardRefund, attestTenderRefund } from "./tender-refund-sends.js";
import { cancelBillRequest, closeWithoutPayingPath } from "./testing/cancel-bill.js";
import { REASONS } from "./testing/adjustment-venue.js";
import {
  openedCorrection as openedCorrectionOn,
  previewedSplit,
} from "./testing/invoice-correction.js";
import {
  fiscalRecordCount,
  groupedTabWith,
  inTx,
  provisionBillVenue,
  seatedWith,
  send,
  tabWith,
  type Answer,
  type BillVenue,
} from "./testing/bill-venue.js";
import {
  cancelBody,
  cancelItemRequest,
  cancelReasonId,
  GIVE_AWAY_REASON,
  reasonIdOf,
  refundableCancel,
  seedGivenAwayLine,
} from "./testing/cancel-line.js";
import {
  expectClosedByButton,
  expectStillOpen,
  pressClose,
} from "./testing/exactly-paid-fixture.js";
import { heldRow } from "./testing/held-row.js";
import { issueOrderInvoice, printOrderForTest } from "./testing/issue-order.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { revisionOf as partyRevisionOf, serve } from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import {
  signStripeBody,
  stripeSessionEvent,
  verifyingStripe,
} from "./testing/fake-stripe-webhook.js";
import { mountWebhook } from "./webhook.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import { parkOrder } from "./working-order-open.js";
import "./errors.js";

const RING = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});

let venue: BillVenue;
let counter: ZoneOffers;
let managerCookie: string;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    counter = await inTx(venue, (tx) =>
      offerProducts(tx, { zone: "counter", orderStart: "counter" }),
    );
    // The first till's profile may close bills as deferred payments, so that route's row reaches
    // its clock check.
    await inTx(venue, async (tx) => {
      const [device] = await tx
        .select({ profileId: devices.deviceProfileId })
        .from(devices)
        .where(eq(devices.id, venue.deviceId));
      const [profile] = await tx
        .select({ capabilities: deviceProfiles.capabilities })
        .from(deviceProfiles)
        .where(eq(deviceProfiles.id, device!.profileId));
      await tx
        .update(deviceProfiles)
        .set({ capabilities: [...(profile!.capabilities as string[]), "close-deferred"] })
        .where(eq(deviceProfiles.id, device!.profileId));
    });
    const session = await withTransaction(db, (tx) =>
      startManagementSession(tx, { method: "password", personId: venue.adminId }),
    );
    managerCookie = `${MANAGEMENT_COOKIE}=${session.token}`;
    // The dashboard asks a stuck payment's provider only when it is connected: the fake is served
    // under the Stripe seat's credential, which the webhook's secret also comes from.
    await withTransaction(db, (tx) =>
      putCredential(tx, RING, {
        personId: null,
        purpose: "payments.stripe",
        value: {
          secretKey: "sk_test_ok",
          webhookSecret: "whsec_gate",
          successUrl: "https://example.test/ok",
          cancelUrl: "https://example.test/no",
        },
      }),
    );
  },
});

let invoiceNumber = 9_000;

/** A sale row of its own and the record input for it: positive and simplified unless told. */
async function saleInput(
  options: {
    total?: string;
    counterparty?: SaleForFiscalRecord["counterparty"];
    correctsSaleId?: SaleForFiscalRecord["saleId"];
  } = {},
): Promise<SaleForFiscalRecord> {
  const id = brandSaleId(randomUUID());
  const number = invoiceNumber++;
  const issuedAt = venue.clock.now().instant;
  const negative = options.total?.startsWith("-") === true;
  await venue.db.insert(sales).values({
    id,
    ...jobOrigin("readiness_test"),
    nodeId: venue.cfg.nodeId,
    seriesId: venue.seriesId,
    invoiceNumber: number,
    issuedAt: issuedAt.toISOString(),
    issuedOffsetMinutes: 60,
    total: 0,
    vatBreakdown: [],
    locale: "es-ES",
    invoiceLocales: ["es-ES"],
    fiscalBackend: "verifactu",
    fiscalState: "recorded",
    correctsSaleId: options.correctsSaleId ?? null,
    correctionReason: correctionReasonFor({ correctsSaleId: options.correctsSaleId }),
  });
  return {
    origin: jobOrigin("readiness_test"),
    nodeId: venue.cfg.nodeId,
    saleId: id,
    seriesId: venue.seriesId,
    seriesCode: "A",
    invoiceNumber: number,
    issuedAt,
    offsetMinutes: 60,
    descriptionOfOperation: "Restaurante",
    total: decimal(negative ? "-12.10" : "12.10"),
    vatBreakdown: [
      {
        rate: decimal("21.00"),
        base: decimal(negative ? "-10.00" : "10.00"),
        tax: decimal(negative ? "-2.10" : "2.10"),
      },
    ],
    counterparty: options.counterparty ?? null,
  };
}

/** A sale recorded through the ungated seat, for the writers that cite one. */
async function recordedOriginal(): Promise<SaleForFiscalRecord> {
  const original = await saleInput();
  await withTransaction(venue.db, (tx) => venue.backend.recordSale(tx, original));
  return original;
}

type Write = (seat: FiscalBackend) => Promise<unknown>;

const writers: Record<string, () => Promise<Write>> = {
  recordSale: async () => {
    const input = await saleInput();
    return (seat) => withTransaction(venue.db, (tx) => seat.recordSale(tx, input));
  },
  recordVoid: async () => {
    const original = await recordedOriginal();
    return (seat) =>
      withTransaction(venue.db, (tx) =>
        seat.recordVoid(tx, original.saleId, "Wrong charge", venue.cfg.nodeId),
      );
  },
  recordCorrection: async () => {
    const original = await recordedOriginal();
    const input = await saleInput({ total: "-12.10", correctsSaleId: original.saleId });
    return (seat) =>
      withTransaction(venue.db, (tx) =>
        seat.recordCorrection(tx, input, { correctsSaleId: original.saleId, reason: "article_80" }),
      );
  },
  recordCredit: async () => {
    const original = await recordedOriginal();
    const input = await saleInput({ total: "-12.10" });
    return (seat) =>
      withTransaction(venue.db, (tx) =>
        seat.recordCredit!(tx, input, { creditedSaleId: original.saleId }),
      );
  },
};

describe.each(Object.keys(writers))("the seat's %s behind the start clock gate", (name) => {
  it("throws clock.unconfirmed while the start waits, writing no record, and writes one once confirmed", async () => {
    const write = await writers[name]!();
    const state = startClockState();
    const seat = gateSeatOnStartClock(
      venue.backend,
      startClockGateHolds(
        state,
        () => true,
        () => false,
      ),
    );
    const before = fiscalRecordCount(venue);

    const error = await captureError(() => write(seat));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: "clock.unconfirmed", params: {} });
    // The table's triggers refuse every update and delete, so an unchanged count is unchanged rows.
    expect(fiscalRecordCount(venue)).toBe(before);

    state.confirm("by_person", {});
    await write(seat);

    expect(fiscalRecordCount(venue)).toBe(before + 1);
  });
});

const OVERRIDE = () => ({ personId: venue.adminId, pin: "1234" });

function productIdOf(name: string): string {
  const [row] = venue.db.all<{ id: string }>(sql`select id from products where name = ${name}`);
  return row!.id;
}

const torte = () => [{ menuItemId: counter.offerFor(productIdOf(TORTE)), quantity: "1" }];

function rowCount(table: string, where = sql`1 = 1`): number {
  const [row] = venue.db.all<{ n: number }>(
    sql`select count(*) as n from ${sql.identifier(table)} where ${where}`,
  );
  return row!.n;
}

function moneyState() {
  return {
    records: fiscalRecordCount(venue),
    sales: rowCount("sales"),
    settlements: rowCount("sale_settlements"),
    tenders: rowCount("tenders"),
    payments: rowCount("payments"),
    billPayments: rowCount("bill_payments"),
    billRefunds: rowCount("refunds", sql`bill_payment_id is not null`),
    refunds: rowCount("refunds", sql`sale_id is not null`),
    providerRefunds: rowCount("payment_refunds"),
    adjustments: rowCount("adjustments"),
    heldDiscounts: rowCount("bill_discounts"),
    departures: rowCount("unpaid_departures"),
    deferredClosures: rowCount("deferred_closures"),
    holdOutcomes: rowCount("payments", sql`hold_outcome is not null`),
    settledRefunds: rowCount("refunds", sql`state <> 'pending'`),
    drawerJobs: rowCount("print_jobs", sql`kind = 'drawer'`),
    printJobs: rowCount("print_jobs"),
    collects: venue.card.collectCalls.length,
    refundSends: venue.card.refundCalls.length,
    lookups: venue.card.lookupCalls.length,
    abandonedAsks: venue.card.abandonedAttemptCalls.length,
    orders: venue.db.all(sql`select id, status, revision from working_orders order by id`),
    parties: venue.db.all(sql`select id, state, revision from parties order by id`),
    billPaymentStates: venue.db.all(sql`select id, state from bill_payments order by id`),
    providerPayments: venue.db.all(sql`select id, state from payments order by id`),
    lines: venue.db.all(sql`select * from working_order_lines order by id`),
  };
}

type Counted = Exclude<
  keyof ReturnType<typeof moneyState>,
  "orders" | "parties" | "billPaymentStates" | "providerPayments" | "lines"
>;

interface MoneyRoute {
  send: (app: Hono) => Promise<Answer>;
  /** What the confirmed request adds to: the control's proof that the refusal had work to stop. */
  grows: Counted[];
}

/** A change that leaves `billId` with nothing to pay. */
interface SettlingEdit extends MoneyRoute {
  billId: string;
}

const as = (app: Hono, method: string, path: string, body?: unknown) =>
  send(app, venue.cookie, method, path, body);

function cashPart(amount: string) {
  return {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method: "cash",
    tendered: amount,
    applied: amount,
    tip: "0.00",
  };
}

function readerPart(amount: string) {
  return {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method: "card",
    entry: "reader",
    applied: amount,
    tip: "0.00",
  };
}

/** A Seafood rice bill (35.00) with one part payment taken through the ungated routes. */
async function billPaid(body: Record<string, unknown>) {
  const billId = await tabWith(venue, "Seafood rice");
  const paid = await as(venue.app, "POST", `/api/working-orders/${billId}/payments`, body);
  expect(paid.status).toBe(200);
  return { billId, paymentId: (paid.json.payment as { id: string }).id };
}

function billRefund(billId: string, paymentId: string) {
  const body = {
    submissionId: randomUUID(),
    appliedAmount: "5.00",
    tipAmount: "0.00",
    reason: "Overcharged",
    override: OVERRIDE(),
  };
  return (app: Hono) =>
    as(app, "POST", `/api/working-orders/${billId}/payments/${paymentId}/refunds`, body);
}

/** A Seafood rice bill paid whole, which files its sale; answers the sale, its one tender and the bill. */
async function soldWhole(method: "cash" | "card") {
  const { billId } = await billPaid(method === "cash" ? cashPart("35.00") : readerPart("35.00"));
  const [tender] = await inTx(venue, (tx) =>
    tx
      .select({ saleId: tenders.saleId, tenderId: tenders.id })
      .from(tenders)
      .innerJoin(sales, eq(sales.id, tenders.saleId))
      .where(eq(sales.workingOrderId, billId)),
  );
  return { ...tender!, billId };
}

/** A Seafood rice bill paid whole, then its line cancelled for a refund to name. */
async function soldForRefund(method: "cash" | "card") {
  const sold = await soldWhole(method);
  return { ...sold, cancellationId: await refundableCancel(venue.db, venue.cfg, sold.billId, 1) };
}

/** The id of a correction of `gross`, opened on a new whole-cash sale with the split it previewed. */
async function openedCorrection(gross: string): Promise<string> {
  const { saleId } = await soldWhole("cash");
  const reason = (await inTx(venue, (tx) => listAdjustmentReasons(tx))).find(
    (row) => row.kind === "void" && !row.noteRequired,
  )!;
  const expectedSplit = await previewedSplit(venue, saleId!, { gross });
  return openedCorrectionOn(
    venue,
    saleId!,
    {
      submissionId: randomUUID(),
      gross,
      reasonId: reason.id,
      expectedSplit,
      override: OVERRIDE(),
    },
    venue.cookie,
  );
}

function tenderRefund(saleId: string, tenderId: string, cancellationId: string) {
  const body = {
    submissionId: randomUUID(),
    tenderId,
    cancellationIds: [cancellationId],
    appliedAmount: "5.00",
    tipAmount: "0.00",
    reason: "Overcharged",
    override: OVERRIDE(),
  };
  return (app: Hono) => as(app, "POST", `/api/transactions/${saleId}/refunds`, body);
}

/** A counter order of one Torte, parked by the operator; filed and placed when `issued`. */
async function counterOrder(issued: boolean): Promise<string> {
  const id = randomUUID();
  const deps = { db: venue.db, backend: venue.backend, clock: venue.clock };
  await parkOrder(deps, venue.cfg, {
    id,
    lines: torte(),
    zoneId: counter.zoneId,
    operatorId: venue.operatorId,
  });
  if (issued) {
    const admitted = { ...deps, admission: testTradingAdmission() };
    await issueOrderInvoice(admitted, venue.cfg, id, venue.operatorId);
    await placeOrder(admitted, venue.cfg, id, venue.operatorId);
  }
  return id;
}

const LOST = { kind: "uncertain", reason: "timeout" } as const;

const revisionOf = (billId: string) =>
  venue.db.all<{ revision: number }>(
    sql`select revision from working_orders where id = ${billId}`,
  )[0]!.revision;

/** The name of the venue's first 3.00 dish. */
function threeEuroDish(): string {
  return venue.db.all<{ name: string }>(
    sql`select name from products where unit_price = 300 order by id limit 1`,
  )[0]!.name;
}

/** A party of two 3.00 dishes sent to the kitchen, 3.00 of it paid: taking line 1 off settles it. */
async function halfPaidParty(started: boolean) {
  const dish = threeEuroDish();
  const { tabId } = await seatedWith(venue, dish, dish);
  expect(
    (await as(venue.app, "POST", `/api/working-orders/${tabId}/payments`, cashPart("3.00"))).status,
  ).toBe(200);
  if (started) {
    const [item] = venue.db.all<{ id: string }>(sql`
      select t.id from ticket_items t join working_order_lines l on l.id = t.working_order_line_id
      where l.working_order_id = ${tabId} and l.line_no = 1`);
    await inTx(venue, (tx) => advanceTicketItem(tx, item!.id, "preparing"));
  }
  return tabId;
}

/** Line 1 of `billId`, one 3.00 dish, raised to two with 3.00 paid: cutting it back to one settles it. */
async function halfPaidBeers(billId: string) {
  const raised = await as(venue.app, "PUT", `/api/working-orders/${billId}/lines/1`, {
    portionLineNos: [],
    revision: revisionOf(billId),
    expectedEdit: await readBillEditState(venue.db, billId),
    quantity: "2",
  });
  expect(raised.status).toBe(200);
  expect(
    (await as(venue.app, "POST", `/api/working-orders/${billId}/payments`, cashPart("3.00")))
      .status,
  ).toBe(200);
  return billId;
}

async function settlingCancelItem(billId: string, approver = false): Promise<SettlingEdit> {
  const reasonId = await inTx(venue, cancelReasonId);
  const { path, body } = await cancelItemRequest(venue.db, billId, 1, "1", {
    reasonId,
    ...(approver ? { approver: OVERRIDE() } : {}),
  });
  return { billId, send: (app) => as(app, "POST", path, body), grows: ["sales", "records"] };
}

// Each row builds its own order, bill or sale, so rows never share one.
const moneyRoutes: Record<string, () => Promise<MoneyRoute>> = {
  "a fresh counter basket paid by reader": async () => {
    const id = randomUUID();
    const body = {
      submissionId: randomUUID(),
      method: "card",
      entry: "reader",
      kind: "share",
      shareOf: 1,
      dining: "eat_in",
      basket: { lines: torte(), zoneId: counter.zoneId },
    };
    return {
      send: (app) => as(app, "POST", `/api/working-orders/${id}/payments`, body),
      grows: ["collects", "payments", "billPayments", "sales", "records"],
    };
  },
  "a parked counter basket paid by reader": async () => {
    const id = await counterOrder(false);
    const body = {
      submissionId: randomUUID(),
      method: "card",
      entry: "reader",
      kind: "share",
      shareOf: 1,
      dining: "eat_in",
      basket: { lines: [], zoneId: counter.zoneId },
    };
    return {
      send: (app) => as(app, "POST", `/api/working-orders/${id}/payments`, body),
      grows: ["collects", "payments", "billPayments", "sales", "records"],
    };
  },
  "an issued bill paid by reader": async () => {
    const id = await counterOrder(true);
    const body = readerPart("18.00");
    return {
      send: (app) => as(app, "POST", `/api/working-orders/${id}/payments`, body),
      grows: ["collects", "payments", "billPayments", "tenders"],
    };
  },
  "an open bill that owes nothing": async () => {
    const { tabId } = await seatedWith(venue, threeEuroDish());
    await seedGivenAwayLine(venue, tabId, 1);
    const body = readerPart("0.00");
    return {
      send: (app) => as(app, "POST", `/api/working-orders/${tabId}/payments`, body),
      grows: ["sales", "records"],
    };
  },
  "POST /api/working-orders/:id/payments, an issued bill that owes nothing": async () => {
    const { tabId } = await seatedWith(venue, threeEuroDish());
    await seedGivenAwayLine(venue, tabId, 1);
    await issueOrderInvoice(
      {
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
        admission: testTradingAdmission(),
      },
      venue.cfg,
      tabId,
      venue.operatorId,
    );
    const body = {
      submissionId: randomUUID(),
      expectedEdit: await readBillEditState(venue.db, tabId),
      kind: "contribution",
      amount: "0.00",
      method: "card",
      entry: "reader",
      applied: "0.00",
      tip: "0.00",
    };
    return {
      send: (app) => as(app, "POST", `/api/working-orders/${tabId}/payments`, body),
      grows: ["settlements"],
    };
  },
  "a fresh cash counter sale": async () => {
    const id = randomUUID();
    const body = {
      submissionId: randomUUID(),
      method: "cash",
      kind: "share",
      shareOf: 1,
      tendered: "18.00",
      dining: "eat_in",
      basket: { lines: torte(), zoneId: counter.zoneId },
    };
    return {
      send: (app) => as(app, "POST", `/api/working-orders/${id}/payments`, body),
      grows: ["sales", "tenders", "records", "drawerJobs"],
    };
  },
  "an issued bill paid in cash": async () => {
    const id = await counterOrder(true);
    const body = cashPart("18.00");
    return {
      send: (app) => as(app, "POST", `/api/working-orders/${id}/payments`, body),
      grows: ["tenders", "drawerJobs"],
    };
  },
  "a bill's card part payment": async () => {
    const billId = await tabWith(venue, "Seafood rice");
    const body = readerPart("10.00");
    return {
      send: (app) => as(app, "POST", `/api/working-orders/${billId}/payments`, body),
      grows: ["collects", "billPayments"],
    };
  },
  "a bill's cash part payment": async () => {
    const billId = await tabWith(venue, "Seafood rice");
    const body = cashPart("10.00");
    return {
      send: (app) => as(app, "POST", `/api/working-orders/${billId}/payments`, body),
      grows: ["billPayments", "drawerJobs"],
    };
  },
  "a new cash bill refund": async () => {
    const { billId, paymentId } = await billPaid(cashPart("10.00"));
    return { send: billRefund(billId, paymentId), grows: ["billRefunds", "drawerJobs"] };
  },
  "a new connected card bill refund": async () => {
    const { billId, paymentId } = await billPaid(readerPart("10.00"));
    return { send: billRefund(billId, paymentId), grows: ["billRefunds", "refundSends"] };
  },
  "a pending connected card bill refund sent again": async () => {
    const { billId, paymentId } = await billPaid(readerPart("10.00"));
    const resend = billRefund(billId, paymentId);
    venue.card.scriptNextRefund({ made: false, answer: LOST });
    expect((await resend(venue.app)).json).toMatchObject({ refund: { state: "pending" } });
    return { send: resend, grows: ["lookups"] };
  },
  "a new connected card tender refund": async () => {
    const { saleId, tenderId, cancellationId } = await soldForRefund("card");
    return {
      send: tenderRefund(saleId, tenderId, cancellationId),
      grows: ["refunds", "refundSends"],
    };
  },
  "a new cash tender refund": async () => {
    const { saleId, tenderId, cancellationId } = await soldForRefund("cash");
    return {
      send: tenderRefund(saleId, tenderId, cancellationId),
      grows: ["refunds", "drawerJobs"],
    };
  },
  "a correction's cash leg": async () => {
    const correctionId = await openedCorrection("5.00");
    const body = { submissionId: randomUUID(), amount: "5.00", override: OVERRIDE() };
    return {
      send: (app) => as(app, "POST", `/api/invoice-corrections/${correctionId}/cash`, body),
      grows: ["refunds", "drawerJobs", "sales", "records"],
    };
  },
  "a correction's File now": async () => {
    const correctionId = await openedCorrection("5.00");
    const given = await as(venue.app, "POST", `/api/invoice-corrections/${correctionId}/cash`, {
      submissionId: randomUUID(),
      amount: "2.00",
      override: OVERRIDE(),
    });
    expect(given.status, JSON.stringify(given.json)).toBe(200);
    const fileNow = (given.json.correction as { fileNow: { vatBreakdown: unknown } }).fileNow;
    const body = { expectedSplit: fileNow.vatBreakdown, override: OVERRIDE() };
    return {
      send: (app) => as(app, "POST", `/api/invoice-corrections/${correctionId}/file`, body),
      grows: ["sales", "records"],
    };
  },
  "a pending connected card tender refund sent again": async () => {
    const { saleId, tenderId, cancellationId } = await soldForRefund("card");
    const resend = tenderRefund(saleId, tenderId, cancellationId);
    venue.card.scriptNextRefund({ made: false, answer: LOST });
    expect((await resend(venue.app)).json).toMatchObject({ state: "pending" });
    return { send: resend, grows: ["lookups"] };
  },
  "the retry of a pending tender refund": async () => {
    const { saleId, tenderId, cancellationId } = await soldForRefund("card");
    venue.card.scriptNextRefund({ made: false, answer: LOST });
    const asked = await tenderRefund(saleId, tenderId, cancellationId)(venue.app);
    expect(asked.json).toMatchObject({ state: "pending" });
    const refundId = asked.json.id as string;
    return {
      send: (app) =>
        as(app, "POST", `/api/tender-refunds/${refundId}/retry`, { override: OVERRIDE() }),
      grows: ["lookups"],
    };
  },
  "an unpaid departure": async () => {
    const { partyId, tabId } = await seatedWith(venue, "Red wine bottle");
    const [party] = venue.db.all<{ revision: number }>(
      sql`select revision from parties where id = ${partyId}`,
    );
    const body = {
      billId: tabId,
      expectedPartyRevision: party!.revision,
      reason: "Left without paying",
      override: OVERRIDE(),
    };
    return {
      send: (app) => as(app, "POST", `/api/parties/${partyId}/unpaid-departure`, body),
      grows: ["departures", "records"],
    };
  },
  "a close without paying that takes a dish off a receipt": async () => {
    const party = await seatedWith(venue, "Red wine bottle", "Seafood rice");
    await serve(venue, party, party.tabId, "Seafood rice");
    await printOrderForTest(
      {
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
        admission: testTradingAdmission(),
      },
      venue.cfg,
      party.tabId,
      venue.operatorId,
    );
    const path = `/api/bills/${party.tabId}/close-without-paying`;
    const { shown } = (await as(venue.app, "GET", path)).json;
    const body = {
      submissionId: randomUUID(),
      ending: "unpaid",
      shown,
      expectedPartyRevision: partyRevisionOf(venue, party.partyId),
      expectedEdits: [await readBillEditState(venue.db, party.tabId)],
      override: OVERRIDE(),
    };
    return { send: (app) => as(app, "POST", path, body), grows: ["departures", "records"] };
  },
  "a Print the bill of a full invoice sent by email": async () => {
    // A full invoice names the seller's address.
    await inTx(venue, (tx) =>
      tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" }),
    );
    const { partyId, tabId } = await seatedWith(venue, "Red wine bottle");
    const edit = await readBillEditState(venue.db, tabId);
    const chosen = await as(venue.app, "PUT", `/api/working-orders/${tabId}/invoice-choice`, {
      revision: revisionOf(tabId),
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Harbour Foods",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
      expectedEdit: edit,
    });
    expect(chosen.status, JSON.stringify(chosen.json)).toBe(200);
    // Staged for email, so the bill needs no receipt printer on this till.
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
        .where(eq(workingOrders.id, tabId)),
    );
    const { editorVersion, draftId, draftRevision } = await readBillEditState(venue.db, tabId);
    const [party] = venue.db.all<{ revision: number }>(
      sql`select revision from parties where id = ${partyId}`,
    );
    const body = {
      billId: tabId,
      expectedPartyRevision: party!.revision,
      expectedEdits: [{ billId: tabId, editorVersion, draftId, draftRevision }],
      submissionId: randomUUID(),
      printAnyway: true,
    };
    return {
      send: (app) => as(app, "POST", `/api/parties/${partyId}/end-meal`, body),
      grows: ["sales", "records"],
    };
  },
  "a close as a deferred payment": async () => {
    const id = await counterOrder(false);
    const [order] = await inTx(venue, (tx) =>
      tx
        .select({ revision: workingOrders.revision, invoiceType: workingOrders.invoiceType })
        .from(workingOrders)
        .where(eq(workingOrders.id, id)),
    );
    const body = {
      submissionId: randomUUID(),
      expectedRevision: order!.revision,
      expectedEdit: null,
      expectedTotal: "18.00",
      invoiceType: order!.invoiceType,
      recipient: null,
      receiptLanguage: venue.cfg.locale,
      delivery: null,
      partyFinish: null,
    };
    return {
      send: (app) => as(app, "POST", `/api/working-orders/${id}/close-deferred`, body),
      grows: ["deferredClosures", "records"],
    };
  },
  "a cancel of an order whose invoice was filed": async () => {
    const id = await counterOrder(true);
    const path = closeWithoutPayingPath(id);
    const { shown } = (await as(venue.app, "GET", path)).json;
    const body = await cancelBillRequest(venue.db, id, shown, OVERRIDE());
    return {
      send: (app) => as(app, "POST", path, body),
      grows: ["records"],
    };
  },
};

const settlingEdits: Record<string, () => Promise<SettlingEdit>> = {
  "an adjustment that settles a part-paid bill": async () => {
    const billId = await halfPaidParty(false);
    const reasonId = await inTx(
      venue,
      async (tx) => (await createAdjustmentReason(tx, REASONS.house)).id,
    );
    const body = {
      ...(await cancelBody(venue.db, billId, 1)),
      reasonId,
      approver: OVERRIDE(),
      action: "discount_amount",
      amount: "3.00",
    };
    return {
      billId,
      send: (app) => as(app, "POST", `/api/working-orders/${billId}/adjustments`, body),
      grows: ["adjustments", "sales", "records"],
    };
  },
  "a Cancel item that settles a part-paid bill": async () =>
    settlingCancelItem(await halfPaidParty(false)),
  "a Cancel item of a dish the kitchen started that settles a part-paid bill": async () =>
    settlingCancelItem(await halfPaidParty(true), true),
  "a partial Cancel item that settles a part-paid bill": async () =>
    settlingCancelItem(await halfPaidBeers(await groupedTabWith(venue, threeEuroDish()))),
  "a held-order Save that settles a part-paid bill": async () => {
    const billId = await halfPaidBeers(await tabWith(venue, threeEuroDish()));
    const dishes = venue.db.all<{ id: string }>(sql`
      select id from working_order_lines
      where working_order_id = ${billId} and parent_line_id is null order by line_no`);
    const body = {
      revision: revisionOf(billId),
      expectedEdit: await readBillEditState(venue.db, billId),
      dining: "eat_in",
      lines: heldRow(
        dishes.map((line) => line.id),
        "1",
        { menuItemId: venue.offerFor(threeEuroDish()) },
      ),
    };
    return {
      billId,
      send: (app) => as(app, "PUT", `/api/working-orders/${billId}`, body),
      grows: ["sales", "records"],
    };
  },
};

it("an automatic save and a deliberate one both leave a bill they settle to the button", async () => {
  const id = await halfPaidBeers(await tabWith(venue, threeEuroDish()));
  const save = async (quantity: string, automatic = false) => {
    const dishes = venue.db.all<{ id: string }>(sql`
      select id from working_order_lines
      where working_order_id = ${id} and parent_line_id is null order by line_no`);
    return as(venue.app, "PUT", `/api/working-orders/${id}`, {
      ...(automatic && { automatic }),
      revision: revisionOf(id),
      expectedEdit: await readBillEditState(venue.db, id),
      dining: "eat_in",
      lines: heldRow(
        dishes.map((line) => line.id),
        quantity,
        { menuItemId: venue.offerFor(threeEuroDish()) },
      ),
    });
  };
  const initial = revisionOf(id);
  expect((await save("3", true)).status).toBe(200);
  expect(revisionOf(id)).toBeGreaterThan(initial);
  const savedRevision = revisionOf(id);
  const before = moneyState();
  await expectStillOpen(venue, id, await save("1", true));
  expect(revisionOf(id)).toBeGreaterThan(savedRevision);
  const { sales, records, tenders, billPayments } = before;
  expect(moneyState()).toMatchObject({ sales, records, tenders, billPayments });
  expect((await save("3")).status).toBe(200);
  await expectClosedByButton(venue, venue.cookie, id, await save("1"));
  expect(moneyState()).toMatchObject({ sales: sales + 1, records: records + 1 });
});

describe("the till's money routes behind the start clock gate", () => {
  it("takes a comp but refuses the button that closes the bill until time is confirmed, then files it once", async () => {
    const closes = await tabWith(venue, threeEuroDish());
    const staysOpen = await tabWith(venue, threeEuroDish(), TORTE);
    const reasonId = await inTx(venue, (tx) => reasonIdOf(tx, GIVE_AWAY_REASON));
    const state = startClockState();
    const holds = startClockGateHolds(
      state,
      () => true,
      () => false,
    );
    const app = venue.appWith({
      backend: gateSeatOnStartClock(venue.backend, holds),
      clockUnconfirmed: holds,
    });
    const comp = async (id: string) => {
      const body = { ...(await cancelBody(venue.db, id, 1)), reasonId, action: "comp" };
      return () => as(app, "POST", `/api/working-orders/${id}/adjustments`, body);
    };
    const free = await comp(closes);
    const reduce = await comp(staysOpen);
    await expectStillOpen(venue, closes, await free());
    const submissionId = randomUUID();
    const close = () => pressClose({ db: venue.db, app }, venue.cookie, closes, { submissionId });
    const before = moneyState();

    expect(await close()).toMatchObject({ status: 409, json: { code: "clock.unconfirmed" } });
    expect(moneyState()).toEqual(before);

    const reduced = await reduce();
    expect(reduced.status).toBe(200);
    expect(reduced.json.invoice).toBeUndefined();
    expect(moneyState()).toMatchObject({
      adjustments: before.adjustments,
      heldDiscounts: before.heldDiscounts + 1,
      records: before.records,
      sales: before.sales,
      tenders: before.tenders,
    });

    state.confirm("by_person", {});
    const closed = await close();

    expect(closed).toMatchObject({ status: 200, json: { invoice: { total: "0.00" } } });
    expect(await close()).toEqual(closed);
    expect(fiscalRecordCount(venue, closes)).toBe(1);
    expect(fiscalRecordCount(venue, staysOpen)).toBe(0);
  });

  it.each(Object.keys(moneyRoutes))(
    "%s: refuses clock.unconfirmed while the start waits, moving and writing nothing, and is served once confirmed",
    async (name) => {
      const route = await moneyRoutes[name]!();
      const state = startClockState();
      const holds = startClockGateHolds(
        state,
        () => true,
        () => false,
      );
      const app = venue.appWith({
        backend: gateSeatOnStartClock(venue.backend, holds),
        clockUnconfirmed: holds,
      });
      const before = moneyState();

      const refused = await route.send(app);

      expect(refused.status).toBe(409);
      expect(refused.json).toEqual({ code: "clock.unconfirmed", params: {} });
      expect(moneyState()).toEqual(before);

      state.confirm("by_person", {});
      const served = await route.send(app);

      expect(served.status).toBe(200);
      const after = moneyState();
      for (const counted of route.grows)
        expect(after[counted], counted).toBeGreaterThan(before[counted]);
    },
  );

  it.each(Object.keys(settlingEdits))(
    "%s: goes through while the start waits, filing nothing, and the button is refused until the time is confirmed",
    async (name) => {
      const edit = await settlingEdits[name]!();
      const state = startClockState();
      const holds = startClockGateHolds(
        state,
        () => true,
        () => false,
      );
      const app = venue.appWith({
        backend: gateSeatOnStartClock(venue.backend, holds),
        clockUnconfirmed: holds,
      });
      const press = () => pressClose({ db: venue.db, app }, venue.cookie, edit.billId);
      const { records, sales, tenders, billPayments, drawerJobs } = moneyState();

      await expectStillOpen(venue, edit.billId, await edit.send(app));

      const before = moneyState();
      expect(before).toMatchObject({ records, sales, tenders, billPayments, drawerJobs });

      const refused = await press();

      expect(refused.status).toBe(409);
      expect(refused.json).toEqual({ code: "clock.unconfirmed", params: {} });
      expect(moneyState()).toEqual(before);

      state.confirm("by_person", {});
      const closed = await press();

      expect(closed.status, JSON.stringify(closed.json)).toBe(200);
      const after = moneyState();
      for (const counted of edit.grows)
        expect(after[counted], counted).toBeGreaterThan(before[counted]);
      expect(fiscalRecordCount(venue, edit.billId)).toBe(1);
    },
  );
});

function paymentsApp(backend: FiscalBackend, clockUnconfirmed?: () => boolean): Hono {
  // The fake card provider, offered under the Stripe seat so the dashboard counts it connected.
  const fakeSeat: CardProviderContribution = {
    ...createStripeCardProvider((() => {
      throw new Error("clock-unconfirmed-gate.test: the seat's own Stripe SDK is never built");
    }) as unknown as MakeStripe),
    providerId: "fake",
  };
  const app = new Hono();
  mountPaymentsApi(
    app,
    {
      isPrimary: () => true,
      admission: testTradingAdmission(),
      db: venue.db,
      backend,
      clock: venue.clock,
      cfg: venue.cfg,
      ring: RING,
      environment: "preproduction",
      pool: venue.pool,
      providers: [fakeSeat],
      ...(clockUnconfirmed === undefined ? {} : { clockUnconfirmed }),
    },
    () => {},
  );
  return app;
}

const manager = (app: Hono, path: string, body: unknown = {}) =>
  send(app, managerCookie, "POST", path, body);

const confirmedBy = (outcome: string) => ({ outcome, note: "Seen at the provider", pin: "1234" });

/** A Seafood rice bill's card part payment whose reader stopped answering, left pending. */
async function stalledBillPayment(amount: string) {
  const billId = await tabWith(venue, "Seafood rice");
  venue.card.stallNextCollect();
  await as(venue.app, "POST", `/api/working-orders/${billId}/payments`, readerPart(amount));
  const [row] = venue.db.all<{ id: string; paymentRef: string }>(sql`
    select bp.id, p.payment_ref as paymentRef from bill_payments bp
    join payments p on p.bill_payment_id = bp.id
    where bp.working_order_id = ${billId} and bp.state = 'pending'
  `);
  return row!;
}

/** A refund of 5.00 the provider made but whose answer was lost, left pending; its row's id. */
async function pendingRefund(kind: "bill" | "tender"): Promise<string> {
  venue.card.scriptNextRefund({ made: "completed", answer: LOST });
  if (kind === "bill") {
    const { billId, paymentId } = await billPaid(readerPart("10.00"));
    await billRefund(billId, paymentId)(venue.app);
    const [row] = await inTx(venue, (tx) =>
      tx
        .select({ id: refunds.id, state: refunds.state })
        .from(refunds)
        .where(eq(refunds.billPaymentId, paymentId)),
    );
    expect(row!.state).toBe("pending");
    return row!.id;
  }
  const { saleId, tenderId, cancellationId } = await soldForRefund("card");
  await tenderRefund(saleId, tenderId, cancellationId)(venue.app);
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ id: refunds.id, state: refunds.state })
      .from(refunds)
      .where(eq(refunds.saleId, saleId)),
  );
  expect(row!.state).toBe("pending");
  return row!.id;
}

const NOT_CHARGED = { outcome: "failed", cancelledAtProvider: true } as const;

// Each row builds its own payment, hold or refund, so rows never share one.
const dashboardResolutions: Record<string, () => Promise<MoneyRoute>> = {
  "a stuck bill payment's resolve": async () => {
    const { id } = await stalledBillPayment("10.00");
    return {
      send: async (app) => {
        venue.card.scriptAbandonedAttempt(NOT_CHARGED);
        const answer = await manager(app, `/management-api/payments/bill-payments/${id}/resolve`);
        venue.card.scriptAbandonedAttempt({ outcome: "unknown", reason: "unreachable" });
        return answer;
      },
      grows: ["abandonedAsks"],
    };
  },
  "a stuck bill payment's confirmed outcome": async () => {
    const { id, paymentRef } = await stalledBillPayment("35.00");
    await withTransaction(venue.db, (tx) => failAttempting(tx, { provider: "fake", paymentRef }));
    const path = `/management-api/payments/bill-payments/${id}/attest`;
    return {
      send: (app) => manager(app, path, confirmedBy("received")),
      grows: ["sales", "tenders", "records"],
    };
  },
  "a held payment's outcome": async () => {
    const id = randomUUID();
    const paid = await as(venue.app, "POST", `/api/working-orders/${id}/payments`, {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "card",
      entry: "reader",
      dining: "eat_in",
      basket: { lines: torte(), zoneId: counter.zoneId },
    });
    expect(paid.status).toBe(200);
    const [payment] = venue.db.all<{ id: string }>(
      sql`select id from payments where working_order_id = ${id}`,
    );
    await withTransaction(venue.db, (tx) =>
      recordHold(tx, {
        paymentId: payment!.id,
        providerAmount: decimal("1.80"),
        foundAt: venue.clock.now().instant,
      }),
    );
    const [hold] = venue.db.all<{ id: string }>(
      sql`select id from payments where id = ${payment!.id} and held_at is not null`,
    );
    const body = { outcome: "put_on_bill", note: "Kept", pin: "1234" };
    return {
      send: (app) => manager(app, `/management-api/payments/held/${hold!.id}/outcome`, body),
      grows: ["holdOutcomes"],
    };
  },
  "a pending bill refund's resolve": async () => {
    const id = await pendingRefund("bill");
    return {
      send: (app) => manager(app, `/management-api/payments/bill-refunds/${id}/resolve`),
      grows: ["lookups", "settledRefunds"],
    };
  },
  "a pending bill refund's confirmed outcome": async () => {
    const id = await pendingRefund("bill");
    const path = `/management-api/payments/bill-refunds/${id}/attest`;
    return {
      send: (app) => manager(app, path, confirmedBy("completed")),
      grows: ["settledRefunds"],
    };
  },
  "a pending tender refund's resolve": async () => {
    const id = await pendingRefund("tender");
    return {
      send: (app) => manager(app, `/management-api/payments/tender-refunds/${id}/resolve`),
      grows: ["lookups", "settledRefunds"],
    };
  },
  "a pending tender refund's confirmed outcome": async () => {
    const id = await pendingRefund("tender");
    const path = `/management-api/payments/tender-refunds/${id}/attest`;
    return {
      send: (app) => manager(app, path, confirmedBy("completed")),
      grows: ["settledRefunds"],
    };
  },
};

describe("the dashboard's payment resolutions behind the start clock gate", () => {
  it.each(Object.keys(dashboardResolutions))(
    "%s: refuses clock.unconfirmed while the start waits, moving and writing nothing, and is served once confirmed",
    async (name) => {
      const route = await dashboardResolutions[name]!();
      const state = startClockState();
      const holds = startClockGateHolds(
        state,
        () => true,
        () => false,
      );
      const app = paymentsApp(gateSeatOnStartClock(venue.backend, holds), holds);
      const before = moneyState();

      const refused = await route.send(app);

      expect(refused.status).toBe(409);
      expect(refused.json).toEqual({ code: "clock.unconfirmed", params: {} });
      expect(moneyState()).toEqual(before);

      state.confirm("by_person", {});
      const served = await route.send(app);

      expect(served.status).toBe(200);
      const after = moneyState();
      for (const counted of route.grows)
        expect(after[counted], counted).toBeGreaterThan(before[counted]);
    },
  );
});

// The routes check first; these reach the confirmed-outcome writers' own check (`clockStopsRefund`).
const confirmedOutcomes = {
  "a bill refund's confirmed outcome, written by attestBillCardRefund": {
    kind: "bill",
    attest: attestBillCardRefund,
  },
  "a tender refund's confirmed outcome, written by attestTenderRefund": {
    kind: "tender",
    attest: attestTenderRefund,
  },
} as const;

describe("a manager's confirmed refund outcome behind the start clock gate", () => {
  it.each(Object.keys(confirmedOutcomes) as (keyof typeof confirmedOutcomes)[])(
    "%s: throws clock.unconfirmed while the start waits, settling nothing, and settles once confirmed",
    async (name) => {
      const { kind, attest } = confirmedOutcomes[name];
      const id = await pendingRefund(kind);
      const state = startClockState();
      const deps = {
        db: venue.db,
        backend: gateSeatOnStartClock(
          venue.backend,
          startClockGateHolds(
            state,
            () => true,
            () => false,
          ),
        ),
        admission: testTradingAdmission(),
        clock: venue.clock,
        cfg: venue.cfg,
        refundProviderFor: (provider: string) => venue.pool.get(provider),
      };
      const confirmed = { attestedBy: venue.adminId, note: "Seen at the provider" };
      const before = moneyState();

      const error = await captureError(() => attest(deps, id, "completed", confirmed));

      expect(error).toMatchObject({ code: "clock.unconfirmed", params: {} });
      expect(moneyState()).toEqual(before);

      state.confirm("by_person", {});
      const settled = await attest(deps, id, "completed", confirmed);

      expect(settled.state).toBe("completed");
      expect(moneyState().settledRefunds).toBe(before.settledRefunds + 1);
    },
  );
});

/** The gate's seat, and the till's and dashboard's routes and the refund loops given the gate as
 * boot gives it; the loops `minutesOn` ahead so each pending refund is due for a lookup. */
function gatedOn(holds: () => boolean, minutesOn: number) {
  const backend = gateSeatOnStartClock(venue.backend, holds);
  const base = venue.clock.now();
  const later = { ...base, instant: new Date(base.instant.getTime() + minutesOn * 60_000) };
  return {
    app: venue.appWith({ backend, clockUnconfirmed: holds }),
    dashboard: paymentsApp(backend, holds),
    loop: {
      db: venue.db,
      backend,
      admission: testTradingAdmission(),
      clock: { ...venue.clock, now: () => later },
      cfg: venue.cfg,
      refundProviderFor: (provider: string) => venue.pool.get(provider),
      clockUnconfirmed: holds,
    },
  };
}

type Gated = ReturnType<typeof gatedOn>;

interface RefundWait {
  /** The provider call after whose answer the gate starts holding; a lookup unless given. */
  during?: "lookupRefund" | "sendRefund";
  run: (gated: Gated) => Promise<unknown>;
  /** A route's answer when it leaves the refund pending; 200 unless given. */
  answers?: object;
  /** Sends `run` makes while the gate starts holding. */
  sends?: number;
  /** Settles the refund once confirmed; `run` again unless given. */
  settle?: (gated: Gated) => Promise<unknown>;
}

/** A card refund the provider never made, its answer lost, left pending; the till asks again. */
async function unmadeRefund(kind: "bill" | "tender"): Promise<RefundWait> {
  venue.card.scriptNextRefund({ made: false, answer: LOST });
  if (kind === "bill") {
    const { billId, paymentId } = await billPaid(readerPart("10.00"));
    const resend = billRefund(billId, paymentId);
    expect((await resend(venue.app)).json).toMatchObject({ refund: { state: "pending" } });
    return { run: ({ app }) => resend(app) };
  }
  const { saleId, tenderId, cancellationId } = await soldForRefund("card");
  const asked = await tenderRefund(saleId, tenderId, cancellationId)(venue.app);
  expect(asked.json).toMatchObject({ state: "pending" });
  const path = `/api/tender-refunds/${asked.json.id as string}/retry`;
  return { run: ({ app }) => as(app, "POST", path, { override: OVERRIDE() }) };
}

async function resolvedOnDashboard(kind: "bill" | "tender"): Promise<RefundWait> {
  const path = `/management-api/payments/${kind}-refunds/${await pendingRefund(kind)}/resolve`;
  const answers = { status: 409, json: { code: `${kind}.refund_outcome_unconfirmed` } };
  return { run: ({ dashboard }) => manager(dashboard, path), answers };
}

// Each row builds its own refund, so rows never share one.
const refundWaits: Record<string, () => Promise<RefundWait>> = {
  "a tender refund's retry on the till": () => unmadeRefund("tender"),
  "a bill refund's resend on the till": () => unmadeRefund("bill"),
  "a bill refund's resolve on the dashboard": () => resolvedOnDashboard("bill"),
  "a tender refund's resolve on the dashboard": () => resolvedOnDashboard("tender"),
  "the tender-refund loop": async () => {
    await pendingRefund("tender");
    return { run: ({ loop }) => recoverTenderRefunds(loop) };
  },
  "the refund loop recovering a bill refund": async () => {
    await pendingRefund("bill");
    return { run: ({ loop }) => recoverTenderRefunds(loop) };
  },
  "a new tender refund on the till": async () => {
    const { saleId, tenderId, cancellationId } = await soldForRefund("card");
    const ask = tenderRefund(saleId, tenderId, cancellationId);
    return {
      during: "sendRefund",
      run: ({ app }) => ask(app),
      sends: 1,
      settle: ({ loop }) => recoverTenderRefunds(loop),
    };
  },
};

describe("a card refund whose wait for the time begins during the provider's answer", () => {
  it.each(Object.keys(refundWaits))(
    "%s sends nothing more and settles nothing, and settles once confirmed",
    async (name) => {
      const wait = await refundWaits[name]!();
      const during = wait.during ?? "lookupRefund";
      const state = startClockState();
      let filing = false;
      const holds = startClockGateHolds(
        state,
        () => filing,
        () => false,
      );
      const card = venue.card as unknown as Record<typeof during, (q: unknown) => unknown>;
      const answer = card[during].bind(venue.card);
      const spy = vi.spyOn(card, during).mockImplementation(async (query) => {
        const answered = await answer(query);
        filing = true;
        return answered;
      });
      const before = moneyState();

      try {
        const answered = (await wait.run(gatedOn(holds, 1))) as Answer | undefined;
        // A loop's pass answers a report, not a route's answer.
        if (answered !== undefined && "status" in answered)
          expect(answered).toMatchObject(wait.answers ?? { status: 200 });
      } finally {
        spy.mockRestore();
      }

      expect(filing).toBe(true);
      expect(moneyState()).toMatchObject({
        refundSends: before.refundSends + (wait.sends ?? 0),
        settledRefunds: before.settledRefunds,
        providerRefunds: before.providerRefunds,
      });

      state.confirm("by_person", {});
      await (wait.settle ?? wait.run)(gatedOn(holds, 10));

      expect(moneyState().settledRefunds).toBeGreaterThan(before.settledRefunds);
    },
  );
});

describe("money already moved while the start waits", () => {
  it("a card charged as the gate turns on says so, and Pay records it without charging again once confirmed", async () => {
    const id = randomUUID();
    const before = moneyState();
    const state = startClockState();
    // The box counts as filing records only once the reader has collected, so the route's own
    // check lets the charge through and the sale's record is the first thing the gate refuses.
    const collected = () => venue.card.collectCalls.length > before.collects;
    const app = venue.appWith({
      backend: gateSeatOnStartClock(
        venue.backend,
        startClockGateHolds(state, collected, () => false),
      ),
    });
    const payments = () =>
      venue.db.all(
        sql`select state, sale_id is not null as filed from payments where working_order_id = ${id}`,
      );

    const path = `/api/working-orders/${id}/payments`;
    const body = {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "card",
      entry: "reader",
      dining: "eat_in",
      basket: { lines: torte(), zoneId: counter.zoneId },
    };
    const charged = await as(app, "POST", path, body);

    expect(charged.status).toBe(507);
    expect(charged.json).toEqual({
      code: "sale.charged_not_recorded",
      params: { workingOrderId: id, reason: "clock_unconfirmed" },
    });
    expect(payments()).toEqual([{ state: "captured", filed: 0 }]);
    expect(moneyState()).toMatchObject({ collects: before.collects + 1, records: before.records });

    state.confirm("by_person", {});
    const paid = await as(app, "POST", path, body);

    expect(paid.status).toBe(200);
    expect(paid.json).toMatchObject({ payment: { state: "received" } });
    expect(payments()).toEqual([{ state: "captured", filed: 1 }]);
    expect(moneyState()).toMatchObject({
      collects: before.collects + 1,
      records: before.records + 1,
    });
  });

  it("the webhook stores a hosted payment, with no seat to refuse it", async () => {
    // The webhook takes no fiscal seat (`WebhookDeps`), so no gate can stand in front of it.
    const orderId = await tabWith(venue, threeEuroDish());
    const sessionId = `cs_${randomUUID()}`;
    await withTransaction(venue.db, (tx) =>
      insertInitiated(tx, {
        origin: deviceOrigin(venue.deviceId),
        workingOrderId: brandWorkingOrderId(orderId),
        nodeId: venue.cfg.nodeId,
        provider: "stripe",
        paymentRef: randomUUID(),
        externalRef: sessionId,
        amount: decimal("3.00"),
      }),
    );
    const app = new Hono();
    mountWebhook(
      app,
      {
        db: venue.db,
        ring: RING,
        nodeId: venue.cfg.nodeId,
        admission: testTradingAdmission(),
        environment: "preproduction",
        makeStripe: () => verifyingStripe(),
      },
      () => {},
    );
    const body = stripeSessionEvent({
      type: "checkout.session.completed",
      sessionId,
      amountTotalMinor: 300,
      created: Math.floor(Date.now() / 1000),
    });

    const res = await app.request("/webhooks/stripe", {
      method: "POST",
      headers: { "stripe-signature": signStripeBody(body, "whsec_gate") },
      body,
    });

    expect(res.status).toBe(200);
    expect(venue.db.all(sql`select state from payments where external_ref = ${sessionId}`)).toEqual(
      [{ state: "captured" }],
    );
  });
});

it.each(["release", "retain"])(
  "checks the start clock before a partial-refund %s and serves its eligibility check after confirmation",
  async (action) => {
    const state = startClockState();
    const holds = startClockGateHolds(
      state,
      () => true,
      () => false,
    );
    const app = paymentsApp(gateSeatOnStartClock(venue.backend, holds), holds);
    const path = `/management-api/payments/partial-refunds/${randomUUID()}/${action}`;
    const body = action === "retain" ? { remaining: "60.00", applied: "60.00", tip: "0.00" } : {};
    const before = moneyState();
    expect(await manager(app, path, body)).toEqual({
      status: 409,
      json: { code: "clock.unconfirmed", params: {} },
    });
    expect(moneyState()).toEqual(before);
    state.confirm("by_person", {});
    const served = await manager(app, path, body);
    expect(served.status).toBe(409);
    expect(served.json.code).toBe("payment.not_stuck");
  },
);
