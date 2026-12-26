import { TORTE } from "./testing/venue-dessert.js";
import {
  expectClosedByButton,
  expectStillOpen,
  pressClose,
} from "./testing/exactly-paid-fixture.js";
import { payments } from "@waitron/payments";
import { markOrderPlaced } from "./working-order-counter.js";
import { createAdjustmentReason } from "@waitron/adjustments";
import { REASONS } from "./testing/adjustment-venue.js";
import { cutDownOn, writtenAsItStood } from "./testing/bill-discounts.js";
import { setRoutingCell } from "@waitron/venue-service";
import { attachedPrinter } from "./testing/working-order.test-support.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { gateSeatOnStartClock } from "./start-clock-gate.js";
import { IssuanceRefusal } from "@waitron/core";
import { AppError } from "@waitron/shared";
import { billPayments, incidents, invoiceDeliveries, printJobs, sales } from "@waitron/db";
import { closeBillOnNextDay } from "./testing/later-sale-date-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import { parkOrder } from "./working-order-open.js";
import { saveCounterAddition } from "./testing/counter-addition.js";
import { billShare } from "./testing/bill-payment-fixture.js";
import { openTillSession } from "./testing/session-device.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { readBillEditState } from "./bill-editing.js";
import { saveDraftForTest as saveDraft } from "./testing/draft-command-fixture.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { orderDraftLines, orderDrafts, workingOrderLines, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";

import { issueHeldBill, issueIfFullyPaid } from "./bill-payment-settlement.js";
import {
  paySavedBillInCash,
  previewBillPayment,
  type BillPaymentAsk,
} from "./testing/bill-payment-fixture.js";
import { createOpenOrder } from "./working-order-open.js";
import { withoutRefundNeeds } from "./testing/refund-advice.js";
import {
  inTx,
  paymentRows,
  provisionBillVenue,
  fiscalRecordCount,
  seatedHeldWith,
  seatedWith,
  send,
  statusOf,
  tabWith,
  type BillVenue,
} from "./testing/bill-venue.js";

let venue: BillVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  setup: async (db) => {
    venue = await provisionBillVenue(db);
  },
});

describe("payment reservations and previously received money", () => {
  it.each(["cash", "card"] as const)("refuses a new placed-bill %s collection", async (method) => {
    const billId = await tabWith(venue, TORTE);
    await unsent(billId);
    await placeOrder(
      { ...deps(), admission: testTradingAdmission() },
      venue.cfg,
      billId,
      venue.operatorId,
    );
    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments`,
      billShare(method, "18.00"),
    );
    expect(paid.status).toBe(409);
    expect(paid.json).toMatchObject({ code: "bill.unsent_dishes", params: { billId } });
    expect(fiscalRecordCount(venue, billId)).toBe(0);
    expect(await statusOf(venue, billId)).toBe("placed");
  });

  it.each(["cash", "manual", "reader"] as const)(
    "replays a received %s contribution even after a new draft appears",
    async (method) => {
      const billId = await tabWith(venue, TORTE);
      const body = {
        ...ask("contribution", method === "cash" ? "cash" : "card"),
        ...(method === "cash" ? {} : { entry: method }),
        submissionId: randomUUID(),
        applied: "5.00",
        tip: "0.00",
      };
      const path = `/api/working-orders/${billId}/payments`;
      const first = await send(venue.app, venue.cookie, "POST", path, body);
      expect(first.status).toBe(200);
      await unsent(billId);
      const calls = venue.card.collectCalls.length;
      const replay = await send(venue.app, venue.cookie, "POST", path, body);
      expect(replay).toEqual(withoutRefundNeeds(first));
      expect(await paymentRows(venue, billId)).toHaveLength(1);
      expect(venue.card.collectCalls.length).toBe(calls);
    },
  );

  it("refuses draft save while a reader reservation runs", async () => {
    const p = await seatedWith(venue, TORTE);
    const release = venue.card.holdNextCollect();
    const calls = venue.card.collectCalls.length;
    const pending = send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${p.tabId}/payments`,
      {
        kind: "contribution",
        amount: "5.00",
        method: "card",
        entry: "reader",
        applied: "5.00",
        tip: "0.00",
        submissionId: randomUUID(),
      },
    );
    try {
      await vi.waitFor(() => expect(venue.card.collectCalls.length).toBe(calls + 1));
      await expect(unsent(p.tabId)).rejects.toMatchObject({ code: "order.payment_in_flight" });
    } finally {
      release();
      const paid = await pending;
      expect(paid.status).toBe(200);
    }
  });

  it("defers automatic issuance until the last draft is removed", async () => {
    const billId = await tabWith(venue, TORTE);
    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        ...ask("contribution", "cash"),
        submissionId: randomUUID(),
        applied: "5.00",
        tip: "0.00",
      },
    );
    expect(paid.status).toBe(200);
    const draft = await unsent(billId);
    await venue.db
      .update(workingOrderLines)
      .set({ unitPriceGross: 500 })
      .where(eq(workingOrderLines.workingOrderId, billId));
    const issued = await inTx(venue, (tx) =>
      issueIfFullyPaid(
        tx,
        { ...deps(), admission: testTradingAdmission() },
        venue.cfg,
        billId,
        venue.operatorId,
      ),
    );
    expect(issued).toBeNull();
    expect(fiscalRecordCount(venue, billId)).toBe(0);
    expect(await statusOf(venue, billId)).toBe("open");
    await venue.db.delete(orderDraftLines).where(eq(orderDraftLines.draftId, draft.id));
    const after = await inTx(venue, (tx) =>
      issueIfFullyPaid(
        tx,
        { ...deps(), admission: testTradingAdmission() },
        venue.cfg,
        billId,
        venue.operatorId,
      ),
    );
    expect(after).toMatchObject({ total: "5.00" });
    expect(fiscalRecordCount(venue, billId)).toBe(1);
  });

  it.each(["empty save", "discard"] as const)(
    "leaves a paid bill open after the last fresh draft's %s, for the button to close",
    async (way) => {
      const billId = await tabWith(venue, TORTE);
      const paid = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${billId}/payments`,
        {
          ...ask("contribution", "cash"),
          submissionId: randomUUID(),
          applied: "5.00",
          tip: "0.00",
        },
      );
      expect(paid.status).toBe(200);
      const draft = await unsent(billId);
      await venue.db
        .update(workingOrderLines)
        .set({ unitPriceGross: 500 })
        .where(eq(workingOrderLines.workingOrderId, billId));
      const [bill] = await venue.db
        .select()
        .from(workingOrders)
        .where(eq(workingOrders.id, billId));
      const answer =
        way === "empty save"
          ? await send(venue.app, venue.cookie, "PUT", `/api/parties/${draft.partyId}/drafts`, {
              billId,
              draftId: draft.id,
              revision: draft.revision,
              lines: [],
              expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
            })
          : await send(
              venue.app,
              venue.cookie,
              "POST",
              `/api/parties/${draft.partyId}/drafts/${draft.id}/discard`,
              {
                revision: draft.revision,
                expectedRevision: bill!.revision,
                submissionId: randomUUID(),
                expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
              },
            );
      await expectClosedByButton(venue, venue.cookie, billId, answer);
    },
  );

  it("replays a pending reader reservation and files its capture even with a restored draft", async () => {
    const billId = await tabWith(venue, TORTE);
    const draft = await unsent(billId);
    await venue.db
      .update(orderDrafts)
      .set({ state: "discarded" })
      .where(eq(orderDrafts.id, draft.id));
    const body = {
      kind: "share",
      shareOf: 1,
      method: "card",
      entry: "reader",
      applied: "18.00",
      tip: "0.00",
      submissionId: randomUUID(),
    };
    const path = `/api/working-orders/${billId}/payments`;
    const release = venue.card.holdNextCollect();
    const calls = venue.card.collectCalls.length;
    const pending = send(venue.app, venue.cookie, "POST", path, body);
    try {
      await vi.waitFor(() => expect(venue.card.collectCalls.length).toBe(calls + 1));
      await venue.db.update(orderDrafts).set({ state: "open" }).where(eq(orderDrafts.id, draft.id));
      const replay = await send(venue.app, venue.cookie, "POST", path, body);
      expect(replay.status).toBe(200);
      expect(replay.json).toMatchObject({ outcome: "pending" });
      expect(venue.card.collectCalls.length).toBe(calls + 1);
    } finally {
      release();
      const captured = await pending;
      expect(captured.status).toBe(200);
      expect(captured.json).toMatchObject({ outcome: "received", invoice: { total: "18.00" } });
    }
    expect(fiscalRecordCount(venue, billId)).toBe(1);
    expect(await paymentRows(venue, billId)).toHaveLength(1);
  });
});

function deps() {
  return { db: venue.db, backend: venue.backend, clock: venue.clock };
}

async function unsent(billId: string, ownerId = venue.operatorId, quantity = "2") {
  const [bill] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, billId));
  return inTx(venue, (tx) =>
    saveDraft(tx, bill!.partyId!, ownerId, {
      billId,
      draftId: null,
      revision: 0,
      lines: [
        {
          menuItemId: venue.offerFor(TORTE),
          quantity,
          options: [],
          extras: [],
          note: null,
          courseId: null,
          makeAt: null,
        },
      ],
    }),
  );
}

function ask(kind: BillPaymentAsk["kind"], method: "cash" | "card"): BillPaymentAsk {
  return {
    kind,
    method,
    ...(kind === "contribution" ? { amount: "5.00" } : {}),
    ...(kind === "share" ? { shareOf: 2 } : {}),
    ...(method === "cash" ? { tendered: "18.00" } : {}),
  };
}

describe("unsent dishes block new payments on their own bill", () => {
  it("refuses each bill's own fresh dishes without owner details", async () => {
    const billId = await tabWith(venue, TORTE);
    const anna = await unsent(billId, venue.operatorId, "1.25");
    const [colleague] = await seedPersons(venue.db, { displayName: "Zoë" });
    const otherBillId = randomUUID();
    await inTx(venue, async (tx) => {
      const [bill] = await tx.select().from(workingOrders).where(eq(workingOrders.id, billId));
      await createOpenOrder(tx, venue.cfg, otherBillId, [], "Other bill", {
        partyId: bill!.partyId!,
        existingService: true,
        copyServiceContextFrom: billId,
      });
    });
    await unsent(otherBillId, colleague!.id, "2.5");
    await venue.db
      .update(orderDraftLines)
      .set({
        extras: [{ listId: randomUUID(), picks: [{ productId: randomUUID(), quantity: 9 }] }],
      })
      .where(eq(orderDraftLines.draftId, anna.id));

    await expect(
      previewBillPayment(
        { ...deps(), admission: testTradingAdmission() },
        venue.cfg,
        billId,
        ask("share", "cash"),
      ),
    ).rejects.toMatchObject({
      code: "bill.unsent_dishes",
      params: {
        billId,
      },
    });
    await expect(
      previewBillPayment(
        { ...deps(), admission: testTradingAdmission() },
        venue.cfg,
        otherBillId,
        ask("contribution", "cash"),
      ),
    ).rejects.toMatchObject({
      code: "bill.unsent_dishes",
      params: {
        billId: otherBillId,
      },
    });
  });

  for (const kind of ["contribution", "share"] as const) {
    for (const method of ["cash", "manual", "reader"] as const) {
      it(`refuses ${kind} ${method} preview and create before money or provider work`, async () => {
        const billId = await tabWith(venue, TORTE);
        await unsent(billId);
        const body = {
          ...ask(kind, method === "cash" ? "cash" : "card"),
          ...(method === "cash" ? {} : { entry: method }),
        };
        const calls = venue.card.collectCalls.length;
        const preview = await send(
          venue.app,
          venue.cookie,
          "POST",
          `/api/working-orders/${billId}/payments/preview`,
          body,
        );
        expect(preview).toEqual({
          status: 409,
          json: {
            code: "bill.unsent_dishes",
            params: {
              billId,
            },
          },
        });
        const applied = kind === "contribution" ? "5.00" : "9.00";
        const paid = await send(
          venue.app,
          venue.cookie,
          "POST",
          `/api/working-orders/${billId}/payments`,
          { ...body, submissionId: randomUUID(), applied, tip: "0.00" },
        );
        expect(paid).toEqual(preview);
        expect(await paymentRows(venue, billId)).toEqual([]);
        expect(venue.card.collectCalls.length).toBe(calls);
        expect(fiscalRecordCount(venue, billId)).toBe(0);
        expect(await statusOf(venue, billId)).toBe("open");
      });
    }
  }

  it.each(["open empty", "submitted", "discarded", "another bill"] as const)(
    "allows a payment when the only draft is %s",
    async (state) => {
      const billId = await tabWith(venue, TORTE);
      const draft = await unsent(state === "another bill" ? await tabWith(venue, TORTE) : billId);
      if (state === "open empty")
        await venue.db.delete(orderDraftLines).where(eq(orderDraftLines.draftId, draft.id));
      if (state === "submitted" || state === "discarded")
        await venue.db.update(orderDrafts).set({ state }).where(eq(orderDrafts.id, draft.id));
      const personId = venue.operatorId;
      const sessionId = await openTillSession(venue.db, {
        deviceId: venue.cfg.origin.deviceId,
        personId,
      });
      const result = await paySavedBillInCash(
        { ...deps(), admission: testTradingAdmission() },
        venue.cfg,
        { personId, sessionId },
        billId,
        "18.00",
      );
      expect(result.total).toBe("18.00");
      expect(await statusOf(venue, billId)).toBe("settled");
      expect(fiscalRecordCount(venue, billId)).toBe(1);
    },
  );
});

const clocks = ["unconfirmed", "unusable", "ready", "unconfirmed with guest payment"];
it.each(clocks)("issues once, not at Counter Send but after it (clock: %s)", async (state) => {
  const guest = state === "unconfirmed with guest payment";
  const held = state !== "ready";
  const id = randomUUID();
  const { zoneId } = await inTx(venue, (tx) =>
    offerProducts(tx, { zone: "counter", paidWhen: "ticket_then_pay" }),
  );
  if (held)
    await inTx(venue, async (tx) => {
      const { station } = await attachedPrinter(
        tx,
        { name: "Kitchen " + state },
        "Kitchen printer " + state,
      );
      await setRoutingCell(
        tx,
        { row: { kind: "all" }, zoneId },
        { kind: "station", stationId: station.id },
      );
    });
  const menuItemId = venue.offerFor(TORTE);
  const fiscal = { ...deps(), admission: testTradingAdmission() };
  await parkOrder(fiscal, venue.cfg, {
    id,
    zoneId,
    operatorId: venue.operatorId,
    lines: [{ menuItemId, quantity: "1" }],
  });
  await placeOrder(fiscal, venue.cfg, id, venue.operatorId);
  const { revision } = await inTx(venue, (tx) =>
    saveCounterAddition(tx, venue, venue.operatorId, id, menuItemId),
  );
  const pay = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${id}/payments`,
    billShare("cash", "36.00"),
  );
  expect(pay.json).toMatchObject({ code: "bill.unsent_dishes" });
  expect(await paymentRows(venue, id)).toHaveLength(0);
  await inTx(venue, (tx) =>
    tx.insert(billPayments).values({
      workingOrderId: id,
      submissionId: randomUUID(),
      fingerprint: "paid",
      kind: "contribution",
      method: guest ? "card" : "cash",
      applied: 3600,
      tendered: guest ? null : 3600,
      tip: 0,
      state: "received",
      receivedAt: new Date().toISOString(),
      requestedBy: guest ? null : venue.operatorId,
      source: guest ? "customer" : "device",
      deviceId: guest ? null : venue.deviceId,
    }),
  );
  const issue = () =>
    inTx(venue, (tx) => issueIfFullyPaid(tx, fiscal, venue.cfg, id, venue.operatorId));
  expect(await issue()).toBeNull();
  expect(
    await inTx(venue, (tx) => issueHeldBill(tx, fiscal, venue.cfg, id, venue.operatorId)),
  ).toBeNull();
  expect(fiscalRecordCount(venue, id)).toBe(0);
  const [addition] = await venue.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, id))
    .orderBy(workingOrderLines.lineNo)
    .offset(1)
    .limit(1);
  const body = {
    submissionId: randomUUID(),
    revision,
    expectedEdit: null,
    saveOnly: false,
    lines: [{ menuItemId, workingOrderLineId: addition!.id, quantity: "1" }],
  };
  const submit = () =>
    send(venue.app, venue.cookie, "POST", `/api/working-orders/${id}/rounds`, body);
  if (held) {
    let waiting = true;
    const holds = () => waiting && (state === "unconfirmed" || guest);
    const clock = {
      ...venue.clock,
      now: () => {
        const reading = venue.clock.now();
        return waiting && state === "unusable"
          ? { ...reading, instant: new Date("2024-10-27T12:00:00Z") }
          : reading;
      },
    };
    const backend = gateSeatOnStartClock(venue.backend, holds);
    const app = venue.appWith({ backend, clock, clockUnconfirmed: holds });
    const recover = () =>
      settlePendingBillPayments({
        ...fiscal,
        cfg: venue.cfg,
        backend,
        clockUnconfirmed: holds,
        clock,
      });
    const jobs = () => venue.db.select({ id: printJobs.id }).from(printJobs);
    const before = await jobs();
    const sent = await send(app, venue.cookie, "POST", `/api/working-orders/${id}/rounds`, body);
    await expectStillOpen(venue, id, sent, "placed");
    expect(sent.json).toMatchObject({ status: "placed", revision: revision + 1 });
    expect(await jobs()).toHaveLength(before.length + 1);
    expect(await recover()).toMatchObject({ errors: [] });
    expect(await pressClose({ db: venue.db, app }, venue.cookie, id)).toMatchObject({
      status: 409,
      json: { code: state === "unusable" ? "clock.unusable" : "clock.unconfirmed" },
    });
    waiting = false;
    expect(await recover()).toMatchObject({ errors: [] });
    await expectStillOpen(venue, id, sent, "placed");
    const failure = vi
      .spyOn(venue.backend, "recordSale")
      .mockRejectedValueOnce(new Error("write failed"));
    const failed = await pressClose(venue, venue.cookie, id).finally(() => failure.mockRestore());
    expect(failed.status).toBe(500);
    await expectClosedByButton(venue, venue.cookie, id, sent, "placed");
    expect(await jobs()).toHaveLength(before.length + 1);
    expect(await recover()).toMatchObject({ errors: [] });
    expect(await submit()).toEqual(sent);
    expect(await jobs()).toHaveLength(before.length + 1);
    expect(await paymentRows(venue, id)).toHaveLength(1);
    expect(fiscalRecordCount(venue, id)).toBe(1);
    return;
  }
  const sent = await submit();
  await expectStillOpen(venue, id, sent, "placed");
  expect(sent.json).toMatchObject({ status: "placed", revision: revision + 1 });
  const mismatch = "fiscal.fingerprint_mismatch";
  const refusing = vi.spyOn(venue.backend, "recordSale").mockRejectedValueOnce(
    new IssuanceRefusal(new AppError(mismatch, {}), {
      origin: venue.cfg.origin,
      detectedAt: new Date(),
    }),
  );
  const refused = await pressClose(venue, venue.cookie, id).finally(() => refusing.mockRestore());
  expect(refused.json).toMatchObject({ code: mismatch });
  expect(fiscalRecordCount(venue, id)).toBe(0);
  expect(await venue.db.select().from(incidents).where(eq(incidents.code, mismatch))).toHaveLength(
    1,
  );
  await expectClosedByButton(venue, venue.cookie, id, await submit(), "placed");
  expect(await submit()).toEqual(sent);
  expect(await issue()).toBeNull();
});

it("allows payment for a table course already sent on hold", async () => {
  const { tabId } = await seatedHeldWith(venue, TORTE);
  const pay = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${tabId}/payments`,
    billShare("cash", "18.00"),
  );
  expect(pay.json).toMatchObject({ outcome: "received" });
});

it("emails a guest who paid by phone at the day close, for a discount cut down to the dish price", async () => {
  const id = randomUUID();
  const fiscal = { ...deps(), admission: testTradingAdmission() };
  const { zoneId } = await inTx(venue, (tx) =>
    offerProducts(tx, { zone: "counter", paidWhen: "ticket_then_pay" }),
  );
  await inTx(venue, (tx) =>
    createOpenOrder(
      tx,
      { ...venue.cfg, origin: { source: "customer", deviceId: null } },
      id,
      [TORTE, "Steak"].map((name) => ({ menuItemId: venue.offerFor(name), quantity: "1" })),
      null,
      { zoneId },
    ),
  );
  await inTx(venue, async (tx) => {
    await tx
      .update(workingOrderLines)
      .set({ sentAt: new Date().toISOString() })
      .where(eq(workingOrderLines.workingOrderId, id));
    await markOrderPlaced(tx, venue.clock, venue.cfg, id, venue.operatorId);
  });
  const origin = { source: "customer", deviceId: null } as const;
  await inTx(venue, async (tx) => {
    const [payment] = await tx
      .insert(billPayments)
      .values({
        ...origin,
        workingOrderId: id,
        submissionId: randomUUID(),
        fingerprint: "paid",
        kind: "contribution",
        method: "card",
        applied: 2500,
        tip: 0,
        state: "pending",
        ownReceipt: true,
        invoiceType: "F2",
        phoneId: randomUUID(),
        receiptEmail: "guest@example.org",
      })
      .returning({ id: billPayments.id });
    await tx.insert(payments).values({
      ...origin,
      workingOrderId: id,
      nodeId: venue.cfg.nodeId,
      billPaymentId: payment!.id,
      provider: "sumup",
      paymentRef: randomUUID(),
      checkoutId: randomUUID(),
      externalRef: randomUUID(),
      amount: 2500,
      state: "captured",
      settledAt: new Date().toISOString(),
    });
  });
  const cardPass = () => settlePendingBillPayments({ ...fiscal, cfg: venue.cfg });
  expect(await cardPass()).toMatchObject({ received: 1, errors: [] });
  const reason = await inTx(venue, (tx) => createAdjustmentReason(tx, REASONS.complaint));
  const discountId = await cutDownOn(
    venue,
    { staffId: venue.operatorId, reasonId: { complaint: reason.id } },
    id,
  );
  expect(await cardPass()).toMatchObject({ received: 0, errors: [] });
  expect(await statusOf(venue, id)).toBe("placed");
  expect(fiscalRecordCount(venue, id)).toBe(0);

  expect((await closeBillOnNextDay(venue, id)).outcome).toMatchObject({ kind: "issued" });
  expect(await statusOf(venue, id)).toBe("settled");
  expect(
    await venue.db
      .select({ medium: invoiceDeliveries.medium, recipient: invoiceDeliveries.recipient })
      .from(invoiceDeliveries)
      .innerJoin(sales, eq(sales.id, invoiceDeliveries.saleId))
      .where(eq(sales.workingOrderId, id)),
  ).toEqual([{ medium: "email", recipient: "guest@example.org" }]);
  expect(fiscalRecordCount(venue, id)).toBe(1);
  expect(await writtenAsItStood(venue, id)).toMatchObject([
    { data: { discountId, why: "cut_down", takes: "18.00" } },
  ]);
});
