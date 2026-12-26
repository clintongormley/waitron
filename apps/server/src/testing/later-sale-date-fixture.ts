import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import {
  billPayments,
  readVenueClock,
  saleLines,
  sales,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { loadKeyRing, putCredential } from "@waitron/credentials";
import type { TrustedClock } from "@waitron/fiscal";
import { startManagementSession } from "@waitron/identity";
import { insertCapturedPayment, payments, recordAttemptResolution } from "@waitron/payments";
import { liftPaymentGuard } from "@waitron/payments/src/testing/lift-payment-guard.js";
import { createStripeCardProvider, type MakeStripe } from "@waitron/payments-stripe";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import {
  businessDayAt,
  businessDayBounds,
  centsToDecimal,
  decimal,
  workingOrderId as brandWorkingOrderId,
} from "@waitron/shared";
import { closeOfDayConfig, issueBillAtClose } from "../close-of-day.js";
import { mountPaymentsApi } from "../payments-api.js";
import { readTransactionReceipt } from "../transaction-receipt.js";
import { send, type BillVenue } from "./bill-venue.js";
import { clockAt } from "./deferred-close-fixture.js";
import { serveSent } from "./serve-line.js";
import { testTradingAdmission } from "./trading-admission.js";

/** A clock whose every reading is the instant `iso`. */
export function clockAtIso(iso: string): TrustedClock {
  return clockAt(Date.parse(iso));
}

/** A clock 30 hours after the bill's receipt was issued, so in a later trading day. */
export async function clockDayAfter(
  venue: Pick<BillVenue, "db">,
  billId: string,
): Promise<TrustedClock> {
  const [receipt] = await venue.db
    .select({ issuedAt: sales.issuedAt })
    .from(sales)
    .where(eq(sales.workingOrderId, billId));
  return clockAt(Date.parse(receipt!.issuedAt) + 30 * 3600_000);
}

/** The day close of the day after the bill's, its sent dishes marked served, run a minute into that
 * day, or `at` when given. */
export function closeBillOnNextDay(
  venue: Pick<BillVenue, "db" | "backend" | "cfg">,
  billId: string,
  at?: Date,
) {
  serveSent(venue, billId);
  return withTransaction(venue.db, async (tx) => {
    const [{ openedAt }] = await tx
      .select({ openedAt: workingOrders.trustedOpenedAt })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    const venueClock = await readVenueClock(tx);
    const day = businessDayAt(venueClock, new Date(openedAt!));
    const dayStartedAt = new Date(businessDayBounds(venueClock, day).endAt);
    const clock = clockAt(at?.getTime() ?? dayStartedAt.getTime() + 60_000);
    const outcome = await issueBillAtClose(
      tx,
      { db: venue.db, backend: venue.backend, clock, admission: testTradingAdmission() },
      closeOfDayConfig(venue.cfg),
      billId,
      { dayStartedAt, venueClock },
    );
    return { outcome, closedAt: clock.now().instant };
  });
}

/** The dates of the invoice record filed for the sale. */
export function recordDates(venue: Pick<BillVenue, "db">, saleId: string) {
  const [record] = venue.db.all<{ operationDate: string | null; issueDate: string }>(sql`
    select fecha_operacion as operationDate, fecha_expedicion_factura as issueDate
    from verifactu_records where sale_id = ${saleId}`);
  return record!;
}

/** What the order's sale stored, printed and filed, and the VAT rate of each of its lines. */
export async function filedFor(venue: BillVenue, orderId: string) {
  const [sale] = await venue.db
    .select({ id: sales.id, issuedAt: sales.issuedAt, supplyDay: sales.supplyDay })
    .from(sales)
    .where(eq(sales.workingOrderId, orderId));
  const ticket = await withTransaction(venue.db, (tx) =>
    readTransactionReceipt(venue.backend, tx, venue.cfg, sale!.id),
  );
  const rates = (
    await venue.db
      .select({ rate: saleLines.vatRate })
      .from(saleLines)
      .where(eq(saleLines.saleId, sale!.id))
  ).map((line) => line.rate);
  return {
    supplyDay: sale!.supplyDay,
    issuedAt: sale!.issuedAt,
    ticket,
    record: recordDates(venue, sale!.id),
    rates,
  };
}

/** A pending card bill payment whose provider row captured it, each row dated as given: the card
 * row created at `card`, settled at `settled` (default `card`), carrying the provider's checkout
 * start `checkoutStartedAt` when given, and, when `resolved`, the resolution Stripe's check writes
 * for a card it found later. With `ownReceipt`, the payment asks for its own simplified invoice. */
export async function capturedPending(
  venue: BillVenue,
  billId: string,
  cents: number,
  dated: {
    bill: string;
    card: string;
    settled?: string;
    checkoutStartedAt?: string;
    resolved?: boolean;
    ownReceipt?: boolean;
  },
): Promise<{ billPaymentId: string; paymentId: string }> {
  const paymentRef = `captured-${randomUUID()}`;
  const billPaymentId = await withTransaction(venue.db, async (tx) => {
    const [row] = await tx
      .insert(billPayments)
      .values({
        workingOrderId: billId,
        submissionId: randomUUID(),
        fingerprint: "stranded",
        kind: "contribution",
        method: "card",
        applied: cents,
        tip: 0,
        state: "pending",
        requestedBy: venue.operatorId,
        source: "device",
        deviceId: venue.deviceId,
        createdAt: dated.bill,
        ...(dated.ownReceipt === true ? { ownReceipt: true, invoiceType: "F2" as const } : {}),
      })
      .returning({ id: billPayments.id });
    await insertCapturedPayment(tx, {
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      workingOrderId: brandWorkingOrderId(billId),
      provider: venue.card.provider,
      paymentRef,
      amount: centsToDecimal(cents),
      externalRef: `fake-ext-${paymentRef}`,
      settledAt: new Date(dated.settled ?? dated.card),
      billPaymentId: row!.id,
    });
    if (dated.resolved === true)
      await recordAttemptResolution(
        tx,
        { provider: venue.card.provider, paymentRef },
        {
          personId: null,
          outcome: "captured",
          cancelledAtProvider: false,
          providerStatus: "succeeded",
          resolvedAt: new Date(dated.settled ?? dated.card),
        },
      );
    await liftPaymentGuard(tx, () =>
      tx
        .update(payments)
        .set({ createdAt: dated.card, providerCheckoutStartedAt: dated.checkoutStartedAt ?? null })
        .where(eq(payments.paymentRef, paymentRef)),
    );
    return row!.id;
  });
  const [payment] = await venue.db
    .select({ id: payments.id })
    .from(payments)
    .where(eq(payments.paymentRef, paymentRef));
  return { billPaymentId, paymentId: payment!.id };
}

/**
 * A card the reader captured for the bill, whose sale a restart left unfiled for automatic
 * recovery: the card row dated `asked`, its capture and resolution `settled`.
 */
export async function retainedCapture(
  venue: BillVenue,
  billId: string,
  card: { amount: string; asked: string; settled: string },
): Promise<void> {
  const paymentRef = randomUUID();
  await withTransaction(venue.db, async (tx) => {
    await insertCapturedPayment(tx, {
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      workingOrderId: brandWorkingOrderId(billId),
      provider: venue.card.provider,
      paymentRef,
      amount: decimal(card.amount),
      externalRef: `fake-ext-${paymentRef}`,
      settledAt: new Date(card.settled),
    });
    await recordAttemptResolution(
      tx,
      { provider: venue.card.provider, paymentRef },
      {
        personId: null,
        outcome: "captured",
        cancelledAtProvider: false,
        providerStatus: "succeeded",
        resolvedAt: new Date(card.settled),
      },
    );
  });
  await liftPaymentGuard(venue.db, () =>
    venue.db
      .update(payments)
      .set({ createdAt: card.asked })
      .where(eq(payments.paymentRef, paymentRef)),
  );
}

/** The payments routes on `at`'s clock, with a manager signed in (PIN 1234). */
export async function managementPayments(
  venue: BillVenue,
  at: string,
  provider: { providerId?: string; partialRefundRelease?: boolean } = {},
) {
  const ring = loadKeyRing({
    WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
    WAITRON_CREDENTIALS_KEY_VERSION: "1",
  });
  const sid = await withTransaction(venue.db, async (tx) => {
    await putCredential(tx, ring, {
      personId: null,
      purpose: "payments.stripe",
      value: {
        secretKey: "sk_test_ok",
        webhookSecret: "whsec_x",
        successUrl: "https://x/s",
        cancelUrl: "https://x/c",
      },
    });
    return (await startManagementSession(tx, { method: "password", personId: venue.adminId }))
      .token;
  });
  const seat = createStripeCardProvider((() => {
    throw new Error("the seat's own Stripe SDK is never built");
  }) as unknown as MakeStripe);
  const app = new Hono();
  mountPaymentsApi(
    app,
    {
      isPrimary: () => true,
      admission: testTradingAdmission(),
      db: venue.db,
      backend: venue.backend,
      clock: clockAtIso(at),
      cfg: venue.cfg,
      ring,
      environment: "preproduction",
      pool: venue.pool,
      providers: [{ ...seat, providerId: venue.card.provider, ...provider }],
    },
    () => {},
  );
  const cookie = `${MANAGEMENT_COOKIE}=${sid}`;
  return (path: string, body?: unknown, method: "POST" | "GET" = "POST") =>
    send(app, cookie, method, path, body);
}
