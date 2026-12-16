import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { loadKeyRing } from "@waitron/credentials";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { settleFromProviderRow } from "./bill-payments-loop.js";
import { mountPaymentsApi } from "./payments-api.js";
import { capturedPendingPayment, inTx, send, type Answer } from "./testing/bill-venue.js";
import {
  GIVE_AWAY_REASON,
  cancelItemHttp,
  cancelItemsRequest,
  cancelReasonId,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { discountItemsRequest } from "./testing/discount-items.js";
import {
  provisionReopenedSettleVenue,
  reopenedSettleSteps,
  type ReopenedSettleVenue,
} from "./testing/reopened-settle-venue.js";
import { sessionHolding } from "./testing/session-holding.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { dishesOf, reopenInPlace } from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

// Spec §2.3: the corrected receipt is emailed where the last one was emailed and not printed,
// whichever path settles the reopened bill. Each path must pass on whether this box can email.
let v: ReopenedSettleVenue;
let dashboard: { app: Hono; cookie: string };

const invoiceEmailAvailable = () => Promise.resolve(true);

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    v = await provisionReopenedSettleVenue(db);
    const app = new Hono();
    mountPaymentsApi(
      app,
      {
        isPrimary: () => true,
        admission: testTradingAdmission(),
        db,
        backend: v.venue.backend,
        clock: v.venue.clock,
        cfg: v.venue.cfg,
        ring: loadKeyRing({
          WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
          WAITRON_CREDENTIALS_KEY_VERSION: "1",
        }),
        environment: "preproduction",
        pool: v.venue.pool,
        providers: [],
        invoiceEmailAvailable,
      },
      () => {},
    );
    dashboard = { app, ...(await sessionHolding(db, ["hardware.manage", "sale.refund"])) };
  },
});

const venue = () => v.venue;
const { refund, settledCardBill, discountDish, tenderRefundsOf } = settledBillSteps(venue);
const { ok, sendDish, ownSale, correctivesOf, reopeningsOf, printersOf, emailedTo, email } =
  reopenedSettleSteps(() => v);

type Bill = Awaited<ReturnType<typeof settledCardBill>>;

const till = () => venue().appWith({ invoiceEmailAvailable });

const dish = async (billId: string, name: string) =>
  (await dishesOf(venue(), billId)).find((row) => row.name === name)!;

/** Each press that settles the reopened bill, through the path that makes it. */
const PRESSES: [string, (bill: Bill) => Promise<Answer>][] = [
  [
    "cancelling a dish",
    async ({ tabId, partyId }) => {
      await sendDish(partyId, tabId, v.patatas);
      const { lineNo } = await dish(tabId, "Croquettes");
      return cancelItemHttp(venue().db, till(), venue().cookie, tabId, lineNo, undefined, {
        closeConfirmed: true,
      });
    },
  ],
  [
    "cancelling several dishes",
    async ({ tabId, partyId }) => {
      await sendDish(partyId, tabId, v.patatas);
      const { path, body } = await cancelItemsRequest(
        venue().db,
        tabId,
        [(await dish(tabId, "Croquettes")).id],
        { closeConfirmed: true, reasonId: await inTx(venue(), cancelReasonId) },
      );
      return send(till(), venue().cookie, "POST", path, body);
    },
  ],
  [
    "discounting several dishes",
    async ({ tabId, partyId }) => {
      await sendDish(partyId, tabId, v.patatas);
      const { path, body } = await discountItemsRequest(
        venue().db,
        tabId,
        [(await dish(tabId, "Croquettes")).id],
        { reasonId: await inTx(venue(), (tx) => reasonIdOf(tx, GIVE_AWAY_REASON)) },
      );
      return send(till(), venue().cookie, "POST", path, body);
    },
  ],
  [
    "resolving a stuck card payment on the dashboard",
    async ({ tabId, partyId }) => {
      await sendDish(partyId, tabId);
      const id = await capturedPendingPayment(venue(), tabId, 650);
      const path = `/management-api/payments/bill-payments/${id}/resolve`;
      return send(dashboard.app, dashboard.cookie, "POST", path, {});
    },
  ],
  [
    "resolving a stuck card refund on the dashboard",
    async ({ tabId, cardId }) => {
      ok(await discountDish(tabId, "Octopus", "9.50"));
      venue().card.scriptNextRefund({
        made: "completed",
        answer: { kind: "uncertain", reason: "timeout" },
      });
      ok(await refund(tabId, cardId, "9.50", { overpaid: true, submissionId: randomUUID() }));
      const [pending] = tenderRefundsOf(tabId);
      const path = `/management-api/payments/tender-refunds/${pending!.id}/resolve`;
      return send(dashboard.app, dashboard.cookie, "POST", path, {});
    },
  ],
  [
    "the pass that completes card payments",
    async ({ tabId, partyId }) => {
      await sendDish(partyId, tabId);
      const id = await capturedPendingPayment(venue(), tabId, 650);
      await withTransaction(venue().db, (tx) =>
        settleFromProviderRow(
          tx,
          {
            admission: testTradingAdmission(),
            db: venue().db,
            backend: venue().backend,
            clock: venue().clock,
            cfg: venue().cfg,
            invoiceEmailAvailable,
          },
          id,
          new Date(),
        ),
      );
      return { status: 200, json: {} };
    },
  ],
];

describe("a reopened bill whose last receipt was emailed", () => {
  it.each(PRESSES)("is closed by %s with its corrected receipt emailed", async (_name, press) => {
    const bill = await settledCardBill();
    const saleId = await ownSale(bill.tabId);
    await email(saleId, "guest@example.test");
    ok(await reopenInPlace(venue(), bill.tabId));

    ok(await press(bill));

    const [corrective] = correctivesOf(saleId);
    expect(await reopeningsOf(bill.tabId)).toEqual([
      { closedHow: "emailed", correctiveSaleId: corrective!.id },
    ]);
    expect(await emailedTo(corrective!.id)).toEqual([{ recipient: "guest@example.test" }]);
    expect(printersOf(corrective!.id)).toEqual([]);
  });
});
