import { TORTE } from "./testing/venue-dessert.js";
import * as readerPayments from "./bill-reader-payment.js";
import { seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import { completeBillPayment } from "./bill-payment-settlement.js";

import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { MAX_DELIVERY_ATTEMPTS } from "@waitron/printing";
import { invoiceDeliveryAlertSource } from "./alert-sources.js";
import * as receipts from "./receipt-print.js";
import { serveSent } from "./testing/serve-line.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { chooseFullInvoice, CUSTOMER_TAX_ID } from "./testing/full-invoice-give-back.js";
import { recordIncidentOnce, markIncidentHandled } from "@waitron/core";
import { readerNoticeSource } from "./box-staff-notices.js";
import { clockAtIso } from "./testing/later-sale-date-fixture.js";
import { readFindBill } from "./find-bill-bills.js";
import { getBillBalance } from "./bill-balance.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { readBillEditState } from "./bill-editing.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { Hono } from "hono";
import { mountTillApi } from "./till-api.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { holdDiscount } from "./testing/bill-discounts.js";
import { COMP_BILL_REASON, reasonIdOf } from "./testing/cancel-line.js";
import { observedPaymentBody } from "./testing/bill-payment-fixture.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  billPayments,
  billAdvances,
  printJobs,
  deviceProfiles,
  printers,
  devices,
  floorZones,
  taxpayer,
  workingOrders,
} from "@waitron/db";
import { departments, setProfileServiceAccess } from "@waitron/venue-service";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  SimulatorPaymentProvider,
  payments,
  captureAttempting,
  recordCaptureMismatch,
  failAttempting,
  insertAttempting,
} from "@waitron/payments";
import { AppError, centsToDecimal, workingOrderId } from "@waitron/shared";
import {
  inTx,
  paymentRows,
  provisionBillVenue,
  strandedPending,
  capturedPendingPayment,
  fiscalRecordCount,
  send,
  statusOf,
  seatedWith,
  tabWith,
  tendersOfBill,
  type BillVenue,
  partyRevisionOf,
} from "./testing/bill-venue.js";

import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { personHolding } from "./testing/session-holding.js";
import { loginWithPin } from "@waitron/identity";
import {
  sessionCookieForTest,
  seedSessionDevice,
  revokedDeviceSessionCookie,
} from "./testing/session-device.js";
import "./errors.js";

// A card on a reader against a bill (bill payments design §5, §8 tests 1, 3, 10 and 12): three
// phases, the reservation a pending card holds, retries, and two devices in both orders. Every
// case opens its own bill, so what it reads back is its own.
let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db, { printReceipts: true });
  },
});

interface Body {
  submissionId?: string;
  kind: "contribution" | "share";
  amount?: string;
  shareOf?: number;
  method: "cash" | "card";
  entry?: "manual" | "reader";
  tendered?: string;
  addedTip?: string;
  readerId?: string;
  applied: string;
  tip: string;
}

const tabWithDishes = (...names: string[]) => tabWith(venue, ...names);

function pay(billId: string, body: Body, opts: { cookie?: string } = {}) {
  return send(
    venue.app,
    opts.cookie ?? venue.cookie,
    "POST",
    `/api/working-orders/${billId}/payments`,
    { submissionId: randomUUID(), ...body },
  );
}

function preview(billId: string, body: Omit<Body, "applied" | "tip">) {
  return send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/payments/preview`,
    body,
  );
}

/** A card contribution of `amount` on the reader, the payer adding nothing. */
function cardContribution(billId: string, amount: string, opts: { cookie?: string } = {}) {
  return pay(
    billId,
    {
      kind: "contribution",
      amount,
      method: "card",
      entry: "reader",
      applied: amount,
      tip: "0.00",
    },
    opts,
  );
}

function cashContribution(billId: string, amount: string, opts: { cookie?: string } = {}) {
  return pay(
    billId,
    {
      kind: "contribution",
      amount,
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
    },
    opts,
  );
}

function balance(billId: string) {
  return send(venue.app, venue.cookie, "GET", `/api/working-orders/${billId}/payments`);
}

/** Starts a card contribution whose collect waits; answers the request and its release. */
async function heldCard(billId: string, amount: string, opts: { cookie?: string } = {}) {
  const release = venue.card.holdNextCollect();
  const calls = venue.card.collectCalls.length;
  const answer = cardContribution(billId, amount, opts);
  await vi.waitFor(() => expect(venue.card.collectCalls.length).toBe(calls + 1));
  return { answer, release };
}

async function providerRowOf(billPaymentId: string) {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({
        state: payments.state,
        saleId: payments.saleId,
        amount: payments.amount,
        requestedBy: payments.requestedBy,
      })
      .from(payments)
      .where(eq(payments.billPaymentId, billPaymentId)),
  );
  return row;
}

const originalReceipts = (billId: string) =>
  venue.db.all(sql`select j.id from print_jobs j join sales s on s.id = j.sale_id
          where s.working_order_id = ${billId} and j.kind = 'document' and j.receipt_copy = 0`);

async function settleInTwoShares(billId: string) {
  const sales = () =>
    venue.db.all<{
      id: string;
      total: number;
      counterparty_tax_id: string | null;
      settled_at: string | null;
    }>(sql`select s.id, s.total, s.counterparty_tax_id, t.settled_at
    from sales s left join sale_settlements t on t.sale_id = s.id
    where s.working_order_id = ${billId}`);
  const original = sales();
  expect(original).toMatchObject([{ total: 3500, settled_at: null }]);
  const receipts = originalReceipts(billId);
  expect(fiscalRecordCount(venue, billId)).toBe(1);
  for (const shareOf of [2, 1]) {
    const ask = { kind: "share", shareOf, method: "cash", tendered: "17.50" } as const;
    expect((await preview(billId, ask)).json).toMatchObject({
      kind: "allocated",
      applied: "17.50",
    });
    const body = { ...ask, submissionId: randomUUID(), applied: "17.50", tip: "0.00" };
    const paid = await pay(billId, body);
    expect(paid.json).toMatchObject({
      outcome: "received",
      balance: { outstanding: shareOf === 2 ? "17.50" : "0.00" },
    });
    expect((await pay(billId, body)).json).toMatchObject({ outcome: "received" });
    if (shareOf === 2) expect(sales()).toEqual(original);
  }
  expect(sales()).toEqual([{ ...original[0], settled_at: expect.any(String) }]);
  expect(fiscalRecordCount(venue, billId)).toBe(1);
  expect((await tendersOfBill(venue, billId)).map((row) => row.amount)).toEqual([1750, 1750]);
  expect(originalReceipts(billId)).toEqual(receipts);
  return original[0];
}

it.each(["receipt", "full invoice"])(
  "settles a %s left unpaid once across two shares",
  async (kind) => {
    const { partyId, tabId } = await seatedWith(venue, "Seafood rice");
    if (kind === "full invoice") {
      await venue.db.update(taxpayer).set({ taxpayerDomicile: "8 Main Street, Madrid" });
      await chooseFullInvoice(venue, tabId);
    }
    serveSent(venue, tabId);
    const left = await settledBillSteps(() => venue).leaveUnpaid(partyId, tabId);
    expect(left.status, JSON.stringify(left.json)).toBe(200);
    expect(await settleInTwoShares(tabId)).toMatchObject({
      counterparty_tax_id: kind === "full invoice" ? CUSTOMER_TAX_ID : null,
    });
  },
);

describe("a card on a reader: the three phases (design §5.3)", () => {
  it("reserves the payment while the reader runs, then records it received", async () => {
    const billId = await tabWithDishes("Seafood rice", TORTE);
    const { answer, release } = await heldCard(billId, "20.00");

    const during = await balance(billId);
    const rows = await paymentRows(venue, billId);
    release();
    const paid = await answer;

    expect(rows).toMatchObject([{ state: "pending", method: "card", applied: 2000 }]);
    expect(during.json).toMatchObject({ reserved: "20.00", outstanding: "33.00" });
    expect(venue.card.collectCalls.at(-1)).toMatchObject({
      amount: "20.00",
      billPaymentId: rows[0]!.id,
    });
    expect(paid.status).toBe(200);
    expect(paid.json).toMatchObject({
      outcome: "received",
      payment: { state: "received", applied: "20.00" },
      balance: { received: "20.00", reserved: "0.00", outstanding: "33.00" },
    });
    expect(await providerRowOf(rows[0]!.id)).toMatchObject({
      state: "captured",
      requestedBy: venue.operatorId,
    });
  });

  it("stores the received balance without counting another reader's pending reservation", async () => {
    const billId = await tabWithDishes("Seafood rice");
    const first = await heldCard(billId, "10.00");
    const second = await cardContribution(billId, "5.00", { cookie: venue.cookie2 });
    first.release();
    await first.answer;
    expect(second.status).toBe(200);
    const rows = await paymentRows(venue, billId);
    expect(rows.find((row) => row.applied === 500)).toHaveProperty("remainingAfter", 3000);
    expect(rows.find((row) => row.applied === 1000)).toHaveProperty("remainingAfter", 2000);
  });

  it("charges the reader on the device's own reader, never the other till's", async () => {
    const billId = await tabWithDishes(TORTE);
    await cardContribution(billId, "5.00", { cookie: venue.cookie2 });
    await cardContribution(billId, "5.00");

    expect(venue.card.collectCalls.slice(-2).map((call) => call.readerRef)).toEqual([
      "reader-2",
      "reader-1",
    ]);
  });

  it("charges the reader the request names when it names one", async () => {
    const billId = await tabWithDishes(TORTE);
    const [other] = venue.db.all<{ id: string }>(
      sql`select id from card_readers where provider_ref = 'reader-2'`,
    );
    // The paying till holds the reader it names; the second till gets it back afterwards.
    const holdOther = (deviceId: string) =>
      venue.db.run(
        sql`update card_readers set held_by_device_id = ${deviceId} where id = ${other!.id}`,
      );
    holdOther(venue.deviceId);
    try {
      const paid = await pay(billId, {
        kind: "contribution",
        amount: "5.00",
        method: "card",
        entry: "reader",
        readerId: other!.id,
        applied: "5.00",
        tip: "0.00",
      });

      expect(paid.status).toBe(200);
      expect(venue.card.collectCalls.at(-1)).toMatchObject({ readerRef: "reader-2" });
    } finally {
      holdOther(venue.device2Id);
    }
  });

  it("marks a declined card failed and releases its reservation", async () => {
    const billId = await tabWithDishes("Seafood rice");
    venue.card.failNextCollect();

    const paid = await cardContribution(billId, "20.00");

    expect(paid.status).toBe(200);
    expect(paid.json).toMatchObject({
      outcome: "declined",
      payment: { state: "failed" },
      balance: { received: "0.00", reserved: "0.00", outstanding: "35.00" },
    });
  });

  it("keeps a card the reader stopped answering pending, holding its reservation", async () => {
    const billId = await tabWithDishes("Seafood rice");
    venue.card.stallNextCollect();

    const paid = await cardContribution(billId, "20.00");

    expect(paid.json).toMatchObject({
      outcome: "timeout",
      payment: { state: "pending" },
      balance: { reserved: "20.00", outstanding: "15.00" },
    });
  });

  it("Find a bill shows only the latest failed counted card until its debt is paid", async () => {
    const billId = await tabWithDishes("Seafood rice");
    const found = () => inTx(venue, (tx) => readFindBill(tx, billId));
    const at = "2026-12-21T11:00:00.000Z";
    const common = {
      workingOrderId: billId,
      fingerprint: "payment",
      kind: "contribution",
      applied: 1000,
      requestedBy: venue.operatorId,
      source: "device",
      deviceId: venue.deviceId,
    } as const;
    for (const tip of [100, 200]) {
      await venue.db.insert(billPayments).values({
        ...common,
        submissionId: randomUUID(),
        method: "card",
        tip,
        state: "failed",
        failedAt: "2026-12-21T11:02:00.000Z",
        readerChoice: "count-paid",
        readerChosenAt: at,
        readerChosenBy: venue.operatorId,
      });
    }
    const cash = (applied: number, receivedAt: string) =>
      venue.db.insert(billPayments).values({
        ...common,
        submissionId: randomUUID(),
        method: "cash",
        tendered: applied,
        applied,
        state: "received",
        receivedAt,
      });
    await cash(2500, "2026-12-21T11:01:00.000Z");
    expect.soft(await found()).toMatchObject({ failedCountedCard: "12.00", stillOwed: "10.00" });
    await cash(1000, "2026-12-21T11:03:00.000Z");
    await inTx(venue, (tx) =>
      addTabRound(tx, venue.cfg, billId, [
        { menuItemId: venue.offerFor("Small beer"), quantity: "1", hold: true },
      ]),
    );
    const more = await found();
    expect(more.stillOwed).toBe("3.00");
    expect(more).not.toHaveProperty("failedCountedCard");
  });

  it.each([
    ["sumup", 120, "charged"],
    ["stripe", 60, "charged"],
    ["sumup", 120, "declined"],
    ["sumup", 120, "declined-tip"],
    ["stripe", 60, "declined"],
    ["sumup", 120, "partial"],
    ["sumup", 120, "email"],
    ["sumup", 120, "email unavailable"],
    ["sumup", 120, "no printer"],
    ["sumup", 120, "switched off"],
    ["sumup", 120, "invoice switched off"],
    ["sumup", 120, "printing forbidden"],
    ["sumup", 120, "not queued"],
  ] as const)(
    "holds until a choice after the %s wait of %i seconds and accounts for the late answer once (%s)",
    async (provider, seconds, answer) => {
      const billId = await tabWithDishes("Seafood rice");
      const switchedOff = answer === "switched off" || answer === "invoice switched off";
      if (
        answer === "email" ||
        answer === "email unavailable" ||
        answer === "invoice switched off"
      ) {
        await venue.db.update(taxpayer).set({ taxpayerDomicile: "8 Main Street, Madrid" });
        await chooseFullInvoice(venue, billId);
      }
      if (answer === "email" || answer === "email unavailable") {
        const recipient = "guest@example.com";
        const invoiceDelivery = { medium: "email" as const, recipient, personId: venue.operatorId };
        await inTx(venue, (tx) =>
          tx.update(workingOrders).set({ invoiceDelivery }).where(eq(workingOrders.id, billId)),
        );
      }
      const tip = answer === "declined-tip" ? 200 : 0;
      const billPaymentId = await strandedPending(venue, billId, 3500, tip);
      const paymentRef = randomUUID();
      const sent = Date.now() + 30_000;
      const balance = (elapsed: number) =>
        getBillBalance(venue, billId, { now: new Date(sent + elapsed * 1000) });
      await inTx(venue, (tx) =>
        insertAttempting(tx, {
          provider,
          readerDispatchedAt: new Date(sent),
          billPaymentId,
          origin: venue.cfg.origin,
          nodeId: venue.cfg.nodeId,
          workingOrderId: workingOrderId(billId),
          amount: centsToDecimal(3500 + tip),
          paymentRef,
        }),
      );
      const found = () => inTx(venue, (tx) => readFindBill(tx, billId));
      expect((await found()).stillOwed).toBe("35.00");
      expect(await found()).toMatchObject({ pendingReader: true });
      const before = await balance(seconds - 1);
      expect(before.reserved).toBe("35.00");
      expect(before.payments[0]).not.toHaveProperty("canChoose");
      expect(await balance(seconds)).toMatchObject({
        reserved: "35.00",
        outstanding: "0.00",
        payments: [{ state: "pending", canChoose: true }],
      });
      const { submissionId } = (await paymentRows(venue, billId))[0]!;
      const choose = (elapsed: number, decision: string, cookie = venue.cookie) =>
        send(
          venue.appAt(clockAtIso(new Date(sent + elapsed * 1000).toISOString())),
          cookie,
          "POST",
          `/api/working-orders/${billId}/payments/${submissionId}/${decision}`,
        );
      const count = provider === "sumup";
      const decision = count ? "count-paid" : "replace";
      expect((await choose(seconds - 1, decision)).json).toMatchObject({ outcome: "unavailable" });
      if (
        answer === "email unavailable" ||
        answer === "no printer" ||
        switchedOff ||
        answer === "printing forbidden" ||
        answer === "not queued" ||
        answer === "email"
      ) {
        const till = eq(devices.id, venue.deviceId);
        const [device] = await venue.db.select().from(devices).where(till);
        const printer = eq(printers.id, device!.receiptPrinterId!);
        const profile = eq(deviceProfiles.id, device!.deviceProfileId!);
        const [settings] = await venue.db.select().from(deviceProfiles).where(profile);
        if (answer === "printing forbidden")
          await venue.db
            .update(deviceProfiles)
            .set({
              capabilities: (settings!.capabilities as string[]).filter(
                (c) => c !== "print-receipt",
              ),
            })
            .where(profile);
        if (switchedOff) await venue.db.update(printers).set({ active: false }).where(printer);
        if (answer === "email unavailable" || answer === "no printer")
          await venue.db
            .update(devices)
            .set({ receiptPrinterId: null })
            .where(eq(devices.id, venue.deviceId));
        if (answer === "email unavailable")
          venue.db.run(
            sql.raw(`create trigger no_email before insert on invoice_deliveries
          when new.medium='email' begin select raise(abort,'email unavailable'); end`),
          );
        const queue =
          answer === "not queued"
            ? vi.spyOn(receipts, "enqueueOriginalReceipt").mockResolvedValueOnce("not_queued")
            : undefined;
        try {
          expect((await choose(seconds, decision)).json).toMatchObject({ outcome: decision });
          expect((await balance(seconds)).payments[0]).toMatchObject({
            readerChoice: "count-paid",
          });
          expect(fiscalRecordCount(venue, billId)).toBe(1);
          const now = new Date(sent + seconds * 1000);
          const alerts = async () =>
            (
              await inTx(venue, async (tx) => invoiceDeliveryAlertSource().read({ tx, now }))
            ).filter((alert) => alert.params?.orderId === billId);
          if (answer === "email") {
            const rows = venue.db.all(sql`select d.medium from invoice_deliveries d
          join sales s on s.id=d.sale_id where s.working_order_id=${billId}`);
            expect(rows).toEqual([{ medium: "email" }]);
            expect(await alerts()).toEqual([]);
          } else
            expect(await alerts()).toMatchObject([
              { code: "invoice_delivery.failed", params: { orderId: billId } },
            ]);
          if (switchedOff) {
            await venue.db.update(printers).set({ active: true }).where(printer);
            expect(await alerts()).toEqual([]);
            if (answer === "switched off") {
              venue.db
                .run(sql`update print_jobs set status='failed', attempts=${MAX_DELIVERY_ATTEMPTS}, last_error='refused', claimed_at=${now.toISOString()}
                where kind='document' and sale_id in (select id from sales where working_order_id=${billId})`);
              expect(await alerts()).toMatchObject([{ code: "invoice_delivery.failed" }]);
            }
          }
        } finally {
          queue?.mockRestore();
          if (switchedOff) await venue.db.update(printers).set({ active: true }).where(printer);
          if (answer === "printing forbidden")
            await venue.db
              .update(deviceProfiles)
              .set({ capabilities: settings!.capabilities })
              .where(profile);
          await venue.db
            .update(devices)
            .set({ receiptPrinterId: device!.receiptPrinterId })
            .where(till);
          if (answer === "email unavailable") venue.db.run(sql.raw("drop trigger no_email"));
        }
        return;
      }
      const attempts = await Promise.all([
        choose(seconds, decision),
        choose(seconds, decision, venue.cookie2),
      ]);
      expect(attempts.map(({ json }) => json)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ outcome: decision, ...(count ? {} : { stop: "unavailable" }) }),
          expect.objectContaining({ outcome: "unavailable" }),
        ]),
      );
      expect(
        (await choose(seconds + 1, count ? "replace" : "count-paid", venue.cookie2)).json,
      ).toMatchObject({ outcome: "unavailable" });
      expect(await paymentRows(venue, billId)).toMatchObject([
        {
          state: "pending",
          readerChoice: decision,
          readerChosenBy: venue.operatorId,
          readerChosenAt: new Date(sent + seconds * 1000).toISOString(),
        },
      ]);
      const after = await balance(seconds + 2);
      expect(after).toMatchObject({
        received: "0.00",
        reserved: count ? "35.00" : "0.00",
        outstanding: count ? "0.00" : "35.00",
        payments: [{ readerChoice: decision }],
      });
      expect(after.payments[0]).not.toHaveProperty("canChoose");
      expect(fiscalRecordCount(venue, billId)).toBe(count ? 1 : 0);
      const originals = () => originalReceipts(billId);
      const beforeCapture = originals();
      if (count) expect(beforeCapture).toHaveLength(1);
      const notices = async () =>
        (
          await inTx(venue, (tx) =>
            readerNoticeSource(venue.deviceId).read({ tx, reading: venue.clock.now() }),
          )
        ).filter((n) => n.key === "card/" + billId);
      const issued = await found();
      expect(await notices()).toEqual([]);
      expect(issued.countedPending).toBe(count ? true : undefined);
      expect(issued.stillOwed).toBe(count ? "0.00" : "35.00");
      expect(issued).not.toHaveProperty("failedCountedCard");
      if (answer === "declined" || answer === "declined-tip") {
        expect(issued).not.toHaveProperty("restoredCardIds");
        expect((await attest(billId, billPaymentId, { outcome: "failed" })).json.code).toBe(
          "bill.payment_not_stuck",
        );
        await inTx(venue, (tx) => failAttempting(tx, { provider, paymentRef }));
        await venue.db
          .update(payments)
          .set({
            resolutionOutcome: "failed",
            resolutionCancelledAtProvider: true,
            resolutionProviderStatus: "failed",
            resolvedAt: new Date(sent + (seconds + 3) * 1000).toISOString(),
          })
          .where(eq(payments.paymentRef, paymentRef));
        expect((await choose(seconds + 4, "check")).json).toMatchObject({ outcome: "failed" });
        if (!count) {
          expect((await found()).stillOwed).toBe("35.00");
          expect(await found()).not.toHaveProperty("failedCountedCard");
          return;
        }
        const amount = tip ? "37.00" : "35.00";
        expect(await found()).toMatchObject({
          failedCountedCard: amount,
          saleId: issued.saleId,
          stillOwed: "35.00",
          collectionStatus: "waiting_for_payment",
        });
        expect(await notices()).toMatchObject([
          {
            code: "card.not_charged",
            params: { bill: issued.invoiceNumber, amount, difference: "35.00" },
          },
        ]);
        const rollback = new Error("restore profile");
        await expect(
          inTx(venue, async (tx) => {
            const [device] = await tx.select().from(devices).where(eq(devices.id, venue.deviceId));
            const other = (await tx.select().from(floorZones)).find(
              (z) => z.active && z.id !== venue.zoneId,
            )!;
            await setProfileServiceAccess(tx, device!.deviceProfileId, {
              departmentId: other.departmentId,
              allowedZoneIds: [other.id],
              startingZoneId: other.id,
            });
            const hidden = await readerNoticeSource(venue.deviceId).read({
              tx,
              reading: venue.clock.now(),
            });
            expect(hidden.some((n) => n.key === "card/" + billId)).toBe(false);
            throw rollback;
          }),
        ).rejects.toBe(rollback);
        if (tip) {
          expect((await cashContribution(billId, "10.00")).json).toMatchObject({
            outcome: "received",
          });
          expect(await found()).toMatchObject({ failedCountedCard: amount, stillOwed: "25.00" });
          expect((await cashContribution(billId, "25.00")).json).toMatchObject({
            outcome: "received",
          });
        } else {
          await settleInTwoShares(billId);
        }
        expect(await statusOf(venue, billId)).toBe("settled");
        expect(fiscalRecordCount(venue, billId)).toBe(1);
        expect(await notices()).toEqual([]);
        await expect(found()).rejects.toMatchObject({ code: "working_order.not_found" });
        expect(originals()).toEqual(beforeCapture);
        return;
      }
      if (!count) {
        expect((await cashContribution(billId, "35.00")).json).toMatchObject({
          outcome: "received",
        });
        expect(await statusOf(venue, billId)).toBe("settled");
      }
      if (answer === "partial")
        await inTx(venue, (tx) =>
          recordCaptureMismatch(
            tx,
            { raise: recordIncidentOnce, handle: markIncidentHandled },
            {
              provider,
              paymentRef,
              workingOrderId: billId,
              externalRef: paymentRef,
              requestedAmount: "35.00",
              reportedAmount: "20.00",
            },
            new Date(sent + (seconds + 3) * 1000),
          ),
        );
      await inTx(venue, (tx) =>
        captureAttempting(tx, {
          provider,
          paymentRef,
          externalRef: paymentRef,
          ...(answer === "partial" && { amount: centsToDecimal(2000) }),
          settledAt: new Date(sent + (seconds + 3) * 1000),
        }),
      );
      expect((await choose(seconds + 4, "check")).json).toMatchObject({ outcome: "received" });
      if (answer === "partial") {
        expect(await notices()).toMatchObject([
          { code: "card.shortfall", params: { difference: "15.00" } },
        ]);
        expect((await cashContribution(billId, "15.00")).json).toMatchObject({
          outcome: "received",
        });
        expect(await notices()).toEqual([]);
        expect(originals()).toEqual(beforeCapture);
        return;
      }
      expect(await balance(seconds + 5)).toMatchObject({
        status: "settled",
        reserved: "0.00",
        received: count ? "35.00" : "70.00",
        overpaid: count ? "0.00" : "35.00",
      });
      if (count) expect(originals()).toEqual(beforeCapture);
      else
        expect(await notices()).toMatchObject([
          { code: "card.overpaid", params: { difference: "35.00" } },
        ]);
      if (!count) {
        const cash = (await paymentRows(venue, billId)).find((p) => p.method === "cash")!;
        const refund = await send(
          venue.app,
          venue.cookie,
          "POST",
          `/api/working-orders/${billId}/payments/${cash.id}/refunds`,
          {
            submissionId: randomUUID(),
            reason: "Overpaid",
            overpaid: true,
            appliedAmount: "35.00",
            tipAmount: "0.00",
            override: { personId: venue.adminId, pin: "1234" },
          },
        );
        expect(refund.json).toMatchObject({ refund: { state: "completed" } });
        expect(await notices()).toEqual([]);
      }
      expect(fiscalRecordCount(venue, billId)).toBe(1);
    },
  );

  it("applies a capture that reached the box before a stale replacement request", async () => {
    const billId = await tabWithDishes("Seafood rice");
    await capturedPendingPayment(venue, billId, 3500);
    const { submissionId } = (await paymentRows(venue, billId))[0]!;
    const answer = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments/${submissionId}/replace`,
    );
    expect(answer.json).toMatchObject({ outcome: "received" });
    expect(await paymentRows(venue, billId)).toMatchObject([
      { state: "received", readerChoice: null },
    ]);
    expect(await statusOf(venue, billId)).toBe("settled");
  });

  it("lets a second till take only the remaining €15 while a €20 card waits", async () => {
    const billId = await tabWithDishes("Seafood rice");
    venue.card.stallNextCollect();
    await cardContribution(billId, "20.00");
    const calls = venue.card.collectCalls.length;
    const second = { cookie: venue.cookie2 };
    for (const take of [cashContribution, cardContribution]) {
      const refused = await take(billId, "35.00", second);
      expect(refused.status).toBe(409);
      expect(refused.json).toMatchObject({ code: "bill.allocation_changed" });
    }
    expect(venue.card.collectCalls).toHaveLength(calls);
    const cash = await cashContribution(billId, "15.00", second);
    expect(cash.json).toMatchObject({
      outcome: "received",
      balance: { received: "15.00", reserved: "20.00", outstanding: "0.00" },
    });
  });

  it.each([
    ["cash", { method: "cash", tendered: "80.00" }],
    ["a card on the reader", { method: "card", entry: "reader" }],
    ["a hand-keyed card", { method: "card", entry: "manual" }],
  ] as const)(
    "refuses %s for the 80.00 of dishes on a bill a discount brings to 40.00, and writes nothing",
    async (_, way) => {
      const billId = await tabWithDishes("Steak", "Steak", "Red wine bottle");
      await inTx(venue, async (tx) =>
        holdDiscount(
          tx,
          {
            staffId: venue.operatorId,
            reasonId: { complaint: await reasonIdOf(tx, COMP_BILL_REASON) },
          },
          { workingOrderId: billId, percentBp: 5000 },
        ),
      );
      const calls = venue.card.collectCalls.length;
      for (const asked of [
        { kind: "contribution", amount: "80.00" },
        { kind: "share", shareOf: 1 },
      ] as const) {
        const refused = await pay(billId, { ...asked, ...way, applied: "80.00", tip: "0.00" });
        expect(refused).toMatchObject({
          status: 409,
          json: { code: "bill.allocation_changed", params: { preview: { applied: "40.00" } } },
        });
      }
      expect(venue.card.collectCalls).toHaveLength(calls);
      expect(await paymentRows(venue, billId)).toEqual([]);
      expect(fiscalRecordCount(venue, billId)).toBe(0);
      expect((await balance(billId)).json).toMatchObject({
        total: "40.00",
        received: "0.00",
        outstanding: "40.00",
      });
      const paid = await pay(billId, {
        kind: "share",
        shareOf: 1,
        ...way,
        applied: "40.00",
        tip: "0.00",
      });
      expect(paid.json).toMatchObject({ invoice: { total: "40.00" } });
      expect(await paymentRows(venue, billId)).toMatchObject([{ applied: 4000, tip: 0 }]);
    },
  );

  it("marks a card the network refused offline failed: no money moved", async () => {
    const billId = await tabWithDishes("Seafood rice");
    venue.card.offlineNextCollect();

    const paid = await cardContribution(billId, "20.00");

    expect(paid.json).toMatchObject({
      outcome: "network_unavailable",
      payment: { state: "failed" },
      balance: { reserved: "0.00", outstanding: "35.00" },
    });
  });

  it("issues the invoice from the capture that pays the bill, under the device", async () => {
    const billId = await tabWithDishes("Seafood rice", TORTE);
    await cashContribution(billId, "23.00");

    const paid = await cardContribution(billId, "30.00");

    expect(paid.json).toMatchObject({ outcome: "received", invoice: { total: "53.00" } });
    expect(await statusOf(venue, billId)).toBe("settled");
    expect(fiscalRecordCount(venue, billId)).toBe(1);
    const cardPayment = (await paymentRows(venue, billId)).find((row) => row.method === "card")!;
    expect(cardPayment.remainingAfter).toBe(0);
    const filed = await tendersOfBill(venue, billId);
    expect(filed).toHaveLength(2);
    expect(filed.find((tender) => tender.method === "card")).toMatchObject({
      amount: 3000,
      billPaymentId: cardPayment.id,
      saleDeviceId: venue.deviceId,
    });
    expect((await providerRowOf(cardPayment.id))?.saleId).not.toBeNull();
  });

  it("files the invoice a capture completes even when a line never sent has since been archived", async () => {
    const billId = await tabWithDishes("Seafood rice");
    await inTx(venue, (tx) =>
      addTabRound(tx, venue.cfg, billId, [
        { menuItemId: venue.offerFor("Small beer"), quantity: "1", hold: true },
      ]),
    );
    const card = await heldCard(billId, "38.00");
    venue.db.run(sql`update products set active = 0 where name = 'Small beer'`);
    try {
      card.release();
      const paid = await card.answer;

      expect(paid.json).toMatchObject({ outcome: "received", invoice: { total: "38.00" } });
      expect(fiscalRecordCount(venue, billId)).toBe(1);
    } finally {
      venue.db.run(sql`update products set active = 1 where name = 'Small beer'`);
    }
  });

  it("refuses a reader card on a device whose profile does not take integrated cards", async () => {
    const billId = await tabWithDishes("Seafood rice");
    const calls = venue.card.collectCalls.length;

    const paid = await cardContribution(billId, "10.00", { cookie: venue.cookieNoCard });

    expect(paid.status).toBe(403);
    expect(paid.json).toMatchObject({ code: "device.forbidden_action", params: { action: "pay" } });
    expect(venue.card.collectCalls).toHaveLength(calls);
    expect(await paymentRows(venue, billId)).toEqual([]);
  });

  it.each([
    ["captured", "received", "received", "0.00"],
    ["declined", "declined", "failed", "0.00"],
    ["attempting", "timeout", "pending", "1.00"],
  ] as const)(
    "answers a practice %s contribution without charging the till's assigned reader",
    async (simulationOutcome, outcome, state, reserved) => {
      const billId = await tabWithDishes("Seafood rice");
      const app = new Hono();
      mountTillApi(
        app,
        {
          admission: testTradingAdmission(),
          db: venue.db,
          backend: venue.backend,
          clock: venue.clock,
          cfg: venue.cfg,
          secureCookies: false,
          venueLocale: "es-ES",
          cardProvider: new SimulatorPaymentProvider(venue.db),
          pool: venue.pool,
        },
        () => {},
      );
      const path = `/api/working-orders/${billId}/payments`;
      const body = await observedPaymentBody(venue.db, path, {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "1.00",
        method: "card",
        entry: "reader",
        simulationOutcome,
        applied: "1.00",
        tip: "0.00",
      });
      const readerCalls = venue.card.collectCalls.length;
      const paid = await send(app, venue.cookie, "POST", path, body);
      expect(paid).toMatchObject({
        status: 200,
        json: { outcome, payment: { state }, balance: { reserved } },
      });
      expect(venue.card.collectCalls).toHaveLength(readerCalls);
    },
  );

  it("refuses a practice outcome outside practice mode", async () => {
    const billId = await tabWithDishes("Seafood rice");

    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "10.00",
        method: "card",
        entry: "reader",
        simulationOutcome: "captured",
        applied: "10.00",
        tip: "0.00",
      },
    );

    expect(paid.status).toBe(400);
    expect(paid.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "simulationOutcome" },
    });
    expect(await paymentRows(venue, billId)).toEqual([]);
  });

  it("refuses a card from a session whose device has been revoked before any charge", async () => {
    const billId = await tabWithDishes("Seafood rice");
    const calls = venue.card.collectCalls.length;
    const cookie = await revokedDeviceSessionCookie(venue.db, venue.operatorId, "5555");

    const paid = await cardContribution(billId, "10.00", { cookie });

    expect(paid.status).toBe(401);
    expect(paid.json).toMatchObject({ code: "device.unauthorized" });
    expect(venue.card.collectCalls).toHaveLength(calls);
    expect(await paymentRows(venue, billId)).toEqual([]);
  });
});

describe("the box that started a card payment", () => {
  async function nodeOf(billPaymentId: string) {
    return inTx(venue, (tx) =>
      tx
        .select({ nodeId: payments.nodeId })
        .from(payments)
        .where(eq(payments.billPaymentId, billPaymentId)),
    );
  }

  it("records a reader card under this box's node id", async () => {
    const billId = await tabWithDishes("Seafood rice");
    const paid = await cardContribution(billId, "10.00");
    expect(paid.status).toBe(200);
    const [row] = await paymentRows(venue, billId);
    expect(await nodeOf(row!.id)).toEqual([{ nodeId: venue.cfg.nodeId }]);
  });

  it("records the hand-keyed card on this box and ignores a demo source sent by a till", async () => {
    const billId = await tabWithDishes("Seafood rice");
    const paid = await pay(billId, {
      kind: "contribution",
      amount: "10.00",
      method: "card",
      entry: "manual",
      ...{ source: "demo_seed", deviceId: null },
      applied: "10.00",
      tip: "0.00",
    });
    expect(paid.status).toBe(200);
    const [row] = await paymentRows(venue, billId);
    expect(await nodeOf(row!.id)).toEqual([{ nodeId: venue.cfg.nodeId }]);
    expect(
      await inTx(venue, (tx) =>
        tx
          .select({ source: payments.source, deviceId: payments.deviceId })
          .from(payments)
          .where(eq(payments.billPaymentId, row!.id)),
      ),
    ).toEqual([{ source: "device", deviceId: venue.deviceId }]);
  });
});

describe("a malformed payment body", () => {
  const card = {
    submissionId: "s-1",
    kind: "contribution",
    amount: "5.00",
    method: "card",
    entry: "reader",
    applied: "5.00",
    tip: "0.00",
  };
  const cash = { ...card, method: "cash", entry: undefined, tendered: "5.00" };

  it.each([
    ["a list for a body", [], "body"],
    ["an unknown kind", { ...card, kind: "gift" }, "kind"],
    ["the old items kind", { ...card, kind: "items", lines: [{ lineNo: 1 }] }, "kind"],
    ["an unknown method", { ...card, method: "cheque" }, "method"],
    ["an amount on a share", { ...card, kind: "share", shareOf: 2 }, "amount"],
    ["a share of none", { ...card, kind: "share", amount: undefined, shareOf: 0 }, "shareOf"],
    ["a share count on a contribution", { ...card, shareOf: 2 }, "shareOf"],
    ["money with three decimals", { ...card, amount: "5.001" }, "amount"],
    ["cash handed over for a card", { ...card, tendered: "5.00" }, "tendered"],
    ["a malformed added tip", { ...card, addedTip: "-1" }, "addedTip"],
    ["no submission id", { ...card, submissionId: "" }, "submissionId"],
    ["a malformed applied amount", { ...card, applied: "five" }, "applied"],
    ["an unknown entry", { ...card, entry: "swipe" }, "entry"],
    ["an entry on cash", { ...cash, entry: "reader" }, "entry"],
    ["a terminal reference on a reader card", { ...card, externalRef: "OP-1" }, "externalRef"],
    [
      "a terminal reference that is not text",
      { ...card, entry: "manual", externalRef: 7 },
      "externalRef",
    ],
    ["an unknown practice outcome", { ...card, simulationOutcome: "maybe" }, "simulationOutcome"],
    [
      "a reader named on a hand-keyed card",
      { ...card, entry: "manual", readerId: "r" },
      "readerId",
    ],
    ["a reader id that is not an id", { ...card, readerId: "nope" }, "readerId"],
  ] as const)("refuses %s, naming the field", async (_name, body, field) => {
    const billId = await tabWithDishes("Seafood rice");

    const answer = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments`,
      body,
    );

    expect(answer.status).toBe(400);
    expect(answer.json).toMatchObject({ code: "management.request_invalid", params: { field } });
    expect(await paymentRows(venue, billId)).toEqual([]);
  });
});

describe("change versus tip (design §8 test 1)", () => {
  // Steak €25.00 + House salad €12.00 + Small beer €3.00 = €40.00, and a Torte, so €18.00 stays owing.
  const bill = () => tabWithDishes("Steak", "House salad", "Small beer", TORTE);

  it("gives €10.00 change on €50.00 cash for a €40.00 part payment", async () => {
    const billId = await bill();

    const paid = await pay(billId, {
      kind: "contribution",
      amount: "40.00",
      method: "cash",
      tendered: "50.00",
      applied: "40.00",
      tip: "0.00",
    });

    expect(paid.json).toMatchObject({
      payment: { applied: "40.00", change: "10.00", tip: "0.00" },
    });
  });

  it("refuses €10.00 of cash marked as a tip, writing nothing", async () => {
    const billId = await bill();

    const paid = await pay(billId, {
      kind: "contribution",
      amount: "40.00",
      method: "cash",
      tendered: "50.00",
      addedTip: "10.00",
      applied: "40.00",
      tip: "10.00",
    });

    expect(paid).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "addedTip" } },
    });
    expect(await paymentRows(venue, billId)).toEqual([]);
  });

  it("shows €40.00 applied and a €10.00 tip for €50.00 by card BEFORE the reader is asked", async () => {
    const billId = await bill();
    const calls = venue.card.collectCalls.length;

    const shown = await preview(billId, {
      kind: "contribution",
      amount: "40.00",
      method: "card",
      addedTip: "10.00",
    });
    const collectsAfterPreview = venue.card.collectCalls.length;
    const paid = await pay(billId, {
      kind: "contribution",
      amount: "40.00",
      method: "card",
      entry: "reader",
      addedTip: "10.00",
      applied: "40.00",
      tip: "10.00",
    });

    expect(shown.json).toMatchObject({ kind: "allocated", applied: "40.00", tip: "10.00" });
    expect(collectsAfterPreview).toBe(calls);
    expect(venue.card.collectCalls.at(-1)).toMatchObject({ amount: "50.00" });
    expect(paid.json).toMatchObject({
      outcome: "received",
      payment: { applied: "40.00", tip: "10.00", change: null },
      balance: { received: "40.00", tips: "10.00", outstanding: "18.00" },
    });
  });
});

describe("retries (design §8 test 10, §5.1)", () => {
  it("the same submission id twice makes one bill payment, one collect and one tender", async () => {
    const billId = await tabWithDishes(TORTE);
    const submissionId = randomUUID();
    const calls = venue.card.collectCalls.length;
    const body: Body = {
      submissionId,
      kind: "contribution",
      amount: "18.00",
      method: "card",
      entry: "reader",
      applied: "18.00",
      tip: "0.00",
    };

    const first = await pay(billId, body);
    const second = await pay(billId, body);

    expect(first.json).toMatchObject({ outcome: "received", invoice: { total: "18.00" } });
    expect(second.status).toBe(200);
    expect(second.json).toMatchObject({ outcome: "received", invoice: { total: "18.00" } });
    expect(venue.card.collectCalls.length).toBe(calls + 1);
    expect(await paymentRows(venue, billId)).toHaveLength(1);
    expect(await tendersOfBill(venue, billId)).toHaveLength(1);
    expect(fiscalRecordCount(venue, billId)).toBe(1);
  });

  it("recovers through a second till without moving the payment to its reader", async () => {
    const billId = await tabWithDishes(TORTE);
    const body: Body = {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "card",
      entry: "reader",
      applied: "18.00",
      tip: "0.00",
    };
    const calls = venue.card.collectCalls.length;
    venue.card.crashNextCollect("captured");
    expect((await pay(billId, body)).status).toBe(500);
    const retried = await pay(billId, body, { cookie: venue.cookie2 });
    expect(retried.json).toMatchObject({ outcome: "received", invoice: { total: "18.00" } });
    expect(venue.card.collectCalls.length).toBe(calls + 1);
    expect(await statusOf(venue, billId)).toBe("settled");
    expect(fiscalRecordCount(venue, billId)).toBe(1);
    expect(
      venue.db.all(sql`
      select r.provider_ref, p.sale_id = s.id as linked
      from payments p join card_readers r on r.id = p.reader_id
      join sales s on s.working_order_id = p.working_order_id
      where p.working_order_id = ${billId}
    `),
    ).toEqual([{ provider_ref: "reader-1", linked: 1 }]);
  });

  it("answers a retry of a card still at the reader 'pending' and starts no second collect", async () => {
    const billId = await tabWithDishes("Seafood rice");
    const submissionId = randomUUID();
    const body: Body = {
      submissionId,
      kind: "contribution",
      amount: "10.00",
      method: "card",
      entry: "reader",
      applied: "10.00",
      tip: "0.00",
    };
    const release = venue.card.holdNextCollect();
    const calls = venue.card.collectCalls.length;
    const first = pay(billId, body);
    await vi.waitFor(() => expect(venue.card.collectCalls.length).toBe(calls + 1));

    const retry = await pay(billId, body);
    release();
    await first;

    expect(retry.json).toMatchObject({ outcome: "pending", payment: { state: "pending" } });
    expect(venue.card.collectCalls.length).toBe(calls + 1);
    expect(await paymentRows(venue, billId)).toHaveLength(1);
  });

  it("answers a retry of a declined card 'failed' and charges nothing more", async () => {
    const billId = await tabWithDishes("Seafood rice");
    const body: Body = {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "10.00",
      method: "card",
      entry: "reader",
      applied: "10.00",
      tip: "0.00",
    };
    venue.card.failNextCollect();
    await pay(billId, body);
    const calls = venue.card.collectCalls.length;

    const retry = await pay(billId, body);

    expect(retry.json).toMatchObject({ outcome: "failed", payment: { state: "failed" } });
    expect(venue.card.collectCalls.length).toBe(calls);
  });

  it("replays a profile-change refusal as failed without charging, then accepts a fresh payment", async () => {
    const billId = await tabWithDishes("Seafood rice");
    const body: Body = {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "10.00",
      method: "card",
      entry: "reader",
      applied: "10.00",
      tip: "0.00",
    };
    const calls = venue.card.collectCalls.length;
    const collect = vi
      .spyOn(venue.card, "collect")
      .mockRejectedValueOnce(new AppError("device.profile_changed", {}));
    const earlierCalls = collect.mock.calls.length;
    try {
      const refused = await pay(billId, body);
      expect(refused.status).toBe(409);
      expect(refused.json).toMatchObject({ code: "device.profile_changed" });

      const retry = await pay(billId, body);
      expect(retry.status).toBe(200);
      expect(retry.json).toMatchObject({
        outcome: "failed",
        payment: { state: "failed", submissionId: body.submissionId },
        balance: { received: "0.00", reserved: "0.00", outstanding: "35.00" },
      });
      expect(await paymentRows(venue, billId)).toHaveLength(1);
      expect(collect).toHaveBeenCalledTimes(earlierCalls + 1);
      expect(venue.card.collectCalls).toHaveLength(calls);

      const fresh = await pay(billId, { ...body, submissionId: randomUUID() });
      expect(fresh.status).toBe(200);
      expect(fresh.json).toMatchObject({
        outcome: "received",
        payment: { state: "received" },
        balance: { received: "10.00", reserved: "0.00", outstanding: "25.00" },
      });
      expect(await paymentRows(venue, billId)).toHaveLength(2);
      expect(venue.card.collectCalls).toHaveLength(calls + 1);
    } finally {
      collect.mockRestore();
    }
  });

  it("refuses the id with another amount: submission.id_reused, charging nothing", async () => {
    const billId = await tabWithDishes("Seafood rice");
    const submissionId = randomUUID();
    await pay(billId, {
      submissionId,
      kind: "contribution",
      amount: "5.00",
      method: "card",
      entry: "reader",
      applied: "5.00",
      tip: "0.00",
    });
    const calls = venue.card.collectCalls.length;

    const reused = await pay(billId, {
      submissionId,
      kind: "contribution",
      amount: "6.00",
      method: "card",
      entry: "reader",
      applied: "6.00",
      tip: "0.00",
    });

    expect(reused.status).toBe(409);
    expect(reused.json).toMatchObject({ code: "submission.id_reused" });
    expect(venue.card.collectCalls.length).toBe(calls);
  });
});

describe("several devices (design §8 test 12, §5.2), each race in both orders", () => {
  it("cash first, then a card for the same last €40.00: the cash issues the invoice, and the card is refused before any charge", async () => {
    // Steak 25 + House salad 12 + Small beer 3 = €40.00.
    const billId = await tabWithDishes("Steak", "House salad", "Small beer");
    const calls = venue.card.collectCalls.length;

    const cash = await cashContribution(billId, "40.00");
    const card = await cardContribution(billId, "40.00", { cookie: venue.cookie2 });

    expect(cash.json).toMatchObject({ outcome: "received", invoice: { total: "40.00" } });
    expect(card.status).toBe(409);
    expect(card.json).toMatchObject({ code: "working_order.not_open" });
    expect(venue.card.collectCalls.length).toBe(calls);
    expect(await paymentRows(venue, billId)).toHaveLength(1);
  });

  it("cash first while a third card is at the reader: the card for the same last €30.00 is refused order.payment_in_flight", async () => {
    // €58.00: €18.00 paid, a €10.00 card at the reader, then the last €30.00 twice.
    const billId = await tabWithDishes("Steak", "House salad", "Small beer", TORTE);
    await cashContribution(billId, "18.00");
    const third = await heldCard(billId, "10.00");
    const calls = venue.card.collectCalls.length;

    const cash = await cashContribution(billId, "30.00");
    const card = await cardContribution(billId, "30.00", { cookie: venue.cookie2 });
    third.release();
    await third.answer;

    expect(cash.json).toMatchObject({ outcome: "received", balance: { outstanding: "0.00" } });
    expect(card.status).toBe(409);
    expect(card.json).toMatchObject({ code: "order.payment_in_flight" });
    expect(venue.card.collectCalls.length).toBe(calls);
    expect(fiscalRecordCount(venue, billId)).toBe(1);
  });

  it("a card first, then cash for the same last €40.00: the cash is refused, and the card's capture issues the invoice", async () => {
    const billId = await tabWithDishes("Steak", "House salad", "Small beer");
    const card = await heldCard(billId, "40.00");

    const cash = await cashContribution(billId, "40.00", { cookie: venue.cookie2 });
    card.release();
    const captured = await card.answer;

    expect(cash.status).toBe(409);
    expect(cash.json).toMatchObject({ code: "order.payment_in_flight" });
    expect(captured.json).toMatchObject({ outcome: "received", invoice: { total: "40.00" } });
    expect((await paymentRows(venue, billId)).map((row) => row.method)).toEqual(["card"]);
  });

  it("refuses another phone's stale Whole bill while a card reserves part of it", async () => {
    const billId = await tabWithDishes("Red wine bottle", "Steak", "House salad", "Small beer");
    const request = { kind: "share", shareOf: 1, method: "card", entry: "reader" } as const;
    const seen = await send(
      venue.app,
      venue.cookie2,
      "POST",
      `/api/working-orders/${billId}/payments/preview`,
      request,
    );
    expect(seen.json).toMatchObject({ applied: "70.00", tip: "0.00" });
    const card = await heldCard(billId, "30.00");
    const calls = venue.card.collectCalls.length;
    try {
      const refused = await pay(
        billId,
        { ...request, applied: "70.00", tip: "0.00" },
        { cookie: venue.cookie2 },
      );
      expect(refused.status).toBe(409);
      expect(refused.json).toMatchObject({
        code: "bill.allocation_changed",
        params: { preview: { kind: "allocated", applied: "40.00", tip: "0.00" } },
      });
      expect(venue.card.collectCalls.length).toBe(calls);
      expect(await paymentRows(venue, billId)).toMatchObject([{ state: "pending", applied: 3000 }]);
    } finally {
      card.release();
      await card.answer;
    }
    expect((await balance(billId)).json).toMatchObject({
      received: "30.00",
      reserved: "0.00",
      outstanding: "40.00",
    });
  });

  it.each([
    ["the €30.00 card captured first", 0],
    ["the €40.00 card captured first", 1],
  ])(
    "two cards of €30.00 and €40.00 on €70.00, %s: only the second capture issues the invoice",
    async (_name, firstIndex) => {
      // Red wine bottle 30 + Steak 25 + House salad 12 + Small beer 3 = €70.00.
      const billId = await tabWithDishes("Red wine bottle", "Steak", "House salad", "Small beer");
      const cards = [
        await heldCard(billId, "30.00"),
        await heldCard(billId, "40.00", { cookie: venue.cookie2 }),
      ];
      const first = cards[firstIndex]!;
      const second = cards[1 - firstIndex]!;

      first.release();
      const firstAnswer = await first.answer;
      const afterFirst = {
        status: await statusOf(venue, billId),
        filed: fiscalRecordCount(venue, billId),
      };
      second.release();
      const secondAnswer = await second.answer;

      expect(firstAnswer.json).toMatchObject({ outcome: "received" });
      expect(firstAnswer.json.invoice).toBeUndefined();
      expect(afterFirst).toEqual({ status: "open", filed: 0 });
      expect(secondAnswer.json).toMatchObject({ outcome: "received", invoice: { total: "70.00" } });
      expect(fiscalRecordCount(venue, billId)).toBe(1);
      const filed = await tendersOfBill(venue, billId);
      expect(filed.map((tender) => centsToDecimal(tender.amount)).sort()).toEqual([
        "30.00",
        "40.00",
      ]);
    },
  );

  it("takes cash on another device while a card is at the reader, against what the card leaves", async () => {
    const billId = await tabWithDishes("Red wine bottle", "Steak", "House salad", "Small beer");
    const card = await heldCard(billId, "30.00");

    const cash = await cashContribution(billId, "40.00", { cookie: venue.cookie2 });
    const beforeCapture = fiscalRecordCount(venue, billId);
    card.release();
    const captured = await card.answer;

    expect(cash.json).toMatchObject({
      outcome: "received",
      balance: { received: "40.00", reserved: "30.00", outstanding: "0.00" },
    });
    expect(cash.json.invoice).toBeUndefined();
    expect(beforeCapture).toBe(0);
    expect(captured.json).toMatchObject({ invoice: { total: "70.00" } });
  });

  it("refuses a void, a round and abandoning the bill while its card is at the reader, and leaves another bill of the party alone", async () => {
    const billId = await tabWithDishes("Seafood rice", TORTE, "Small beer", "Small beer");
    const drinks = venue.db
      .all<{
        id: string;
      }>(
        sql`select id from working_order_lines where working_order_id = ${billId} and line_no in (3, 4)`,
      )
      .map((row) => row.id);
    const split = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/bills/${billId}/move-dishes`,
      await observedBillActionBody(venue.db, `/api/bills/${billId}/move-dishes`, {
        lineIds: drinks,
        toBillId: null,
        expectedPartyRevision: await partyRevisionOf(venue, billId),
      }),
    );
    expect(split.status).toBe(200);
    const otherBill = split.json.billId as string;
    const card = await heldCard(billId, "10.00");

    const voided = await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 2);
    const [bill] = venue.db.all<{ partyId: string }>(
      sql`select party_id as "partyId" from working_orders where id = ${billId}`,
    );
    const round = await inTx(venue, (tx) =>
      placeGroups(tx, venue.cfg, bill!.partyId, {
        operatorId: venue.operatorId,
        billId,
        groups: [
          { release: "fire", lines: [{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }] },
        ],
      }),
    ).catch((error: unknown) => error);
    const abandoned = await send(
      venue.app,
      venue.cookie,
      "DELETE",
      `/api/working-orders/${billId}`,
      { expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)) },
    );
    const otherLines = await send(
      venue.app,
      venue.cookie,
      "GET",
      `/api/working-orders/${otherBill}/lines`,
    );
    const otherNote = await send(
      venue.app,
      venue.cookie,
      "PUT",
      `/api/working-orders/${otherBill}/lines/1`,
      {
        portionLineNos: [],
        revision: otherLines.json.revision,
        note: "no foam",
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, otherBill)),
      },
    );
    card.release();
    await card.answer;

    for (const refused of [voided, abandoned]) {
      expect(refused.status).toBe(409);
      expect(refused.json).toMatchObject({ code: "order.payment_in_flight" });
    }
    expect(round).toMatchObject({ code: "order.payment_in_flight" });
    expect(otherNote.status).toBe(200);
    expect(await statusOf(venue, billId)).toBe("open");
    expect((await balance(billId)).json).toMatchObject({ total: "53.00", received: "10.00" });
  });
});

async function listed(cookie: string) {
  return (await send(venue.app, cookie, "GET", "/api/bills?owed=true&counter=true")).json.rows;
}

function attest(
  bill: string,
  id: string,
  changes: Record<string, unknown> = {},
  app = venue.app,
  cookie = venue.cookie,
) {
  return send(app, cookie, "POST", `/api/working-orders/${bill}/payments/${id}/attest`, {
    outcome: "received",
    note: " Confirmed ",
    override: { personId: venue.adminId, pin: "1234" },
    ...changes,
  });
}

it("only a manager with a fresh PIN can release the exact restored reservation", async () => {
  const bill = await tabWithDishes("Seafood rice");
  const other = await tabWithDishes("Seafood rice");
  const id = await strandedPending(venue, bill, 500);
  expect((await attest(bill, id)).json.code).toBe("bill.payment_not_stuck");
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  const personId = await personHolding(venue.db, [], { pinHash: fixturePinHash("5555") });
  const deviceId = await seedSessionDevice(venue.db);
  const { token } = await inTx(venue, (tx) =>
    loginWithPin(tx, { personId, deviceId, pin: "5555" }),
  );
  const cookie = await sessionCookieForTest(venue.db, token);
  expect(await listed(cookie)).not.toContainEqual(
    expect.objectContaining({ workingOrderId: bill }),
  );
  expect((await attest(bill, id, {}, venue.app, cookie)).json).toMatchObject({
    code: "authorization.not_permitted",
    params: { permission: "payment.take" },
  });
  const revoked = await revokedDeviceSessionCookie(venue.db, venue.operatorId, "5555");
  expect((await attest(bill, id, {}, venue.app, revoked)).json.code).toBe("device.unauthorized");
  expect((await attest(bill, id, {}, venue.appWith({ isPrimary: () => false }))).json.code).toBe(
    "bill.payment_not_stuck",
  );
  expect(
    (await attest(bill, id, { override: { personId: venue.operatorId, pin: "5555" } })).json.code,
  ).toBe("authorization.not_permitted");
  const live = vi.spyOn(readerPayments, "billPaymentIsLive").mockReturnValueOnce(true);
  try {
    expect((await attest(bill, id)).json.code).toBe("bill.payment_not_stuck");
  } finally {
    live.mockRestore();
  }
  const refuse = vi
    .spyOn(venue.backend, "refuseUntilRecordable")
    .mockRejectedValueOnce(new AppError("clock.unconfirmed", {}));
  try {
    expect((await attest(bill, id)).json.code).toBe("clock.unconfirmed");
  } finally {
    refuse.mockRestore();
  }
  expect((await attest(other, id)).json.code).toBe("bill.payment_not_stuck");
  expect(
    (await attest(bill, id, { override: { personId: venue.adminId, pin: "0000" } })).json.code,
  ).toBe("pin.invalid");
  expect((await attest(bill, id, { note: " " })).json.code).toBe("management.request_invalid");
  expect((await cashContribution(bill, "10.00")).json.code).toBe("copied_bill.unanswered");
  expect((await attest(bill, id, { outcome: "failed" })).json).toEqual({ outcome: "not_charged" });
  expect((await cashContribution(bill, "10.00")).json.code).toBe("copied_bill.unanswered");
  expect(await venue.db.select().from(billPayments).where(eq(billPayments.id, id))).toMatchObject([
    { state: "failed", attestedBy: venue.adminId, attestationNote: "Confirmed" },
  ]);
  expect((await attest(bill, id)).json.code).toBe("bill.payment_not_stuck");
});

it("Find a bill offers only the restored part payment without a provider record", async () => {
  const billId = await tabWithDishes("Seafood rice");
  const missing = await strandedPending(venue, billId, 500);
  const captured = await capturedPendingPayment(venue, billId, 700);
  const found = () => inTx(venue, (tx) => readFindBill(tx, billId));
  expect(await found()).not.toHaveProperty("restoredCardIds");
  await inTx(venue, (tx) =>
    tx.update(workingOrders).set({ beforeRestore: true }).where(eq(workingOrders.id, billId)),
  );
  expect(await found()).toMatchObject({ restoredCardIds: [missing] });
  expect((await attest(billId, captured)).json.code).toBe("bill.payment_not_stuck");
});

it("Find a bill excludes an emergency switch even after a later restore", async () => {
  const bill = await tabWithDishes("Seafood rice");
  const switched = await strandedPending(venue, bill, 500);
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  expect((await attest(bill, switched)).json.code).toBe("bill.payment_not_stuck");
  expect(await inTx(venue, (tx) => readFindBill(tx, bill))).not.toHaveProperty("restoredCardIds");
});

it("Find a bill keeps the pending reader flag when a restored card covers the bill", async () => {
  const bill = await tabWithDishes("Seafood rice");
  const id = await strandedPending(venue, bill, 3500);
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  expect(await inTx(venue, (tx) => readFindBill(tx, bill))).toMatchObject({
    pendingReader: true,
    restoredCardIds: [id],
    billNumber: 1,
  });
  expect(await listed(venue.cookie)).toContainEqual(
    expect.objectContaining({ workingOrderId: bill, partyId: expect.any(String) }),
  );
});

it.each(["print", "email", "later restore", "printer assigned", "final print", "final email"])(
  "restored card original — %s",
  async (action) => {
    for (const department of await inTx(venue, (tx) => tx.select().from(departments)))
      await seedDepartmentReceipt(venue.db, department.id, {
        operationDescription: "Dining",
        email: "dining@example.test",
      });
    const bill = await tabWithDishes("Seafood rice");
    const till = eq(devices.id, venue.device2Id);
    const [device] = await venue.db.select().from(devices).where(till);
    onTestFinished(async () => {
      await venue.db
        .update(devices)
        .set({ receiptPrinterId: device!.receiptPrinterId })
        .where(till);
    });
    if (action !== "printer assigned")
      await venue.db
        .update(devices)
        .set({ receiptPrinterId: null })
        .where(eq(devices.id, venue.device2Id));
    const app = venue.appWith({ invoiceEmailAvailable: async () => true });
    if (action.startsWith("final")) {
      const card = await strandedPending(venue, bill, 3500);
      await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
      expect((await attest(bill, card)).json).toEqual({
        outcome: "received",
        invoiceNumber: expect.any(String),
      });
      const base = "/api/sales/" + bill;
      if (action === "final email") {
        expect(
          (
            await send(app, venue.cookie, "POST", base + "/deliveries", {
              medium: "email",
              recipient: "guest@example.org",
              requestKey: randomUUID(),
            })
          ).json,
        ).toMatchObject({ medium: "email", designation: "original", status: "queued" });
      } else {
        const jobs = () =>
          venue.db.all(
            sql`select j.receipt_copy from print_jobs j join sales s on s.id=j.sale_id where s.working_order_id=${bill} and j.kind='document'`,
          );
        expect(jobs()).toEqual([]);
        expect(
          (await send(app, venue.cookie, "POST", base + "/receipt", { ifOwed: true })).status,
        ).toBe(200);
        expect(jobs()).toEqual([{ receipt_copy: 0 }]);
      }
      return;
    }
    const id = await strandedPending(
      venue,
      bill,
      500,
      0,
      action === "printer assigned" ? { deviceId: venue.deviceId } : undefined,
      true,
    );
    let confirmed: Record<string, unknown> | undefined;
    if (action !== "later restore") {
      await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
      confirmed = (await attest(bill, id)).json;
      expect(confirmed).toMatchObject({ outcome: "received" });
    }
    const saleId = await inTx(venue, async (tx) => {
      if (action === "later restore")
        await completeBillPayment(
          tx,
          { ...venue, admission: testTradingAdmission(), log: () => {} },
          venue.cfg,
          id,
          venue.clock.now().instant,
          {
            attestation: { attestedBy: venue.operatorId, note: "Confirmed" },
            datedByLatestAcceptance: true,
          },
        );
      const [advance] = await tx
        .select()
        .from(billAdvances)
        .where(eq(billAdvances.billPaymentId, id));
      const saleId = advance!.advanceSaleId;
      if (action === "later restore") await leaveOpenBillsForStaffTx(tx, "restore");

      return saleId;
    });
    if (confirmed !== undefined)
      expect(confirmed.advanceSaleId).toBe(action === "printer assigned" ? undefined : saleId);
    if (action === "printer assigned") {
      expect(
        venue.db.all(sql`select receipt_copy from print_jobs where sale_id=${saleId}`),
      ).toEqual([{ receipt_copy: 0 }]);
      expect(
        venue.db.all(sql`select medium from invoice_deliveries where sale_id=${saleId}`),
      ).toEqual([]);
      return;
    }
    const base = "/api/transactions/" + saleId;
    const email = () =>
      send(app, venue.cookie, "POST", base + "/deliveries", {
        medium: "email",
        recipient: "guest@example.org",
        requestKey: randomUUID(),
      });
    if (action === "email") {
      expect((await send(app, venue.cookie, "GET", base + "/receipt-print")).json).toMatchObject({
        status: "not_queued",
      });
      expect((await send(app, venue.cookie, "GET", base + "/deliveries")).json).toMatchObject({
        actions: { email: expect.any(Object) },
      });
      expect((await email()).json).toMatchObject({
        medium: "email",
        designation: "original",
        status: "queued",
      });
      return;
    }
    expect((await send(app, venue.cookie, "POST", base + "/reprint", {})).status).toBe(200);
    expect(venue.db.all(sql`select receipt_copy from print_jobs where sale_id=${saleId}`)).toEqual([
      { receipt_copy: 0 },
    ]);
    await venue.db.update(printJobs).set({ status: "done" }).where(eq(printJobs.saleId, saleId));
    expect((await email()).json.code).toBe("invoice_delivery.full_invoice_required");
  },
);

it("a restored card's receipt owed to a switched-off printer is listed and emailed as the original", async () => {
  for (const department of await inTx(venue, (tx) => tx.select().from(departments)))
    await seedDepartmentReceipt(venue.db, department.id, {
      operationDescription: "Dining",
      email: "dining@example.test",
    });
  const bill = await tabWithDishes("Seafood rice");
  const [till] = await venue.db.select().from(devices).where(eq(devices.id, venue.device2Id));
  const switched = (active: boolean) =>
    venue.db.update(printers).set({ active }).where(eq(printers.id, till!.receiptPrinterId!));
  await switched(false);
  onTestFinished(async () => {
    await switched(true);
  });
  const card = await strandedPending(venue, bill, 500, 0, { deviceId: venue.deviceId }, true);
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  const { advanceSaleId } = (await attest(bill, card)).json;
  expect(advanceSaleId).toEqual(expect.any(String));

  const app = venue.appWith({ invoiceEmailAvailable: async () => true });
  const path = `/api/transactions/${String(advanceSaleId)}/deliveries`;
  const request = { medium: "email", recipient: "guest@example.org", requestKey: randomUUID() };
  expect((await send(app, venue.cookie, "POST", path, request)).json).toMatchObject({
    medium: "email",
    designation: "original",
    status: "queued",
  });
});
