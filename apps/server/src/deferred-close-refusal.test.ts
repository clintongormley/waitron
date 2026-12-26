import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { describe, expect, it, onTestFinished } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode } from "@waitron/db/testing/seed.js";
import {
  invoiceSeries,
  saleSettlements,
  saleVoids,
  sales,
  tenders,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { recordCorrection } from "@waitron/core";
import { payments } from "@waitron/payments";
import { loginWithPin } from "@waitron/identity";
import { saleId as brandSaleId, seriesId as brandSeriesId } from "@waitron/shared";
import { setZoneSalePolicyOverride } from "@waitron/venue-service";
import { readBillEditState } from "./bill-editing.js";
import { saveDraft } from "./order-drafts.js";
import { readDeferredClosure } from "./deferred-close.js";
import { parseTransactionsQuery } from "./find-bill-query.js";
import { readFindTransactions } from "./find-bill-transactions.js";
import { readOrderRevision } from "./working-order-context.js";
import { insertTabRound, priceTabRound } from "./working-order-open.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import {
  abandonHeldOrder,
  placeOrder,
  setOrderInvoiceChoice,
  setOrderReceiptLanguage,
} from "./testing/order-writer-fixture.js";
import {
  cashPayment,
  inTx,
  seatedWith,
  send,
  tendersOfBill,
  withTablePayFirst,
  type Answer,
} from "./testing/bill-venue.js";
import { saveCounterAddition } from "./testing/counter-addition.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { setTipsForTest } from "./testing/payment-settings.js";
import { seedPendingCardPayment } from "./testing/bill-payment-fixture.js";
import { seedReturnedCardSale } from "./testing/returned-sale.js";
import { seedReissuedReceipt } from "./testing/reissued-receipt.js";
import {
  RECIPIENT,
  fiscalWrites,
  refusal,
  deferredCloseVenue,
  type DeferredCloseKit,
} from "./testing/deferred-close-fixture.js";
import { correctCustomer } from "./testing/customer-fix.js";
import {
  adminSessionOf,
  fileCorrectiveOf,
  seedFullInvoiceCorrection,
} from "./testing/invoice-correction.js";
import { LIGHTHOUSE, moveTo } from "./testing/moved-deferred-invoice.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import "./errors.js";

// Every refusal of a deferred close leaves the ledger as it was; beside each, where
// one exists, the legitimate close that must still be served.
let t: DeferredCloseKit;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    t = await deferredCloseVenue(db);
  },
});

async function refusedWithNothingWritten(run: () => Promise<unknown>) {
  const before = await t.ledger();
  const error = await refusal(run());
  expect(await t.ledger()).toEqual(before);
  return error;
}

async function counterRequest(billId: string, over = {}) {
  return t.requestFor(billId, "18.00", null, over);
}

async function issuedSaleOf(billId: string) {
  const [sale] = await inTx(t.venue, (tx) =>
    tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
  );
  return sale!;
}

async function saleById(id: string) {
  const [sale] = await inTx(t.venue, (tx) => tx.select().from(sales).where(eq(sales.id, id)));
  return sale!;
}

/** Corrects the customer's name on the full invoice `saleId`; the correction's sale id. */
function correctDetails(saleId: string): Promise<string> {
  return correctCustomer(
    t.venue,
    saleId,
    { taxId: RECIPIENT.taxId, legalName: "New Customer SL", countryCode: "ES" },
    RECIPIENT.address,
  );
}

async function tendersOn(saleIds: string[]) {
  return inTx(t.venue, (tx) =>
    tx
      .select({ saleId: tenders.saleId, method: tenders.method, amount: tenders.amount })
      .from(tenders)
      .where(inArray(tenders.saleId, saleIds)),
  );
}

function ineligible(billId: string, reason: string) {
  return { code: "deferred_close.ineligible", params: { workingOrderId: billId, reason } };
}

async function correct(saleId: string) {
  await inTx(t.venue, async (tx) => {
    const [series] = await tx
      .select({ id: invoiceSeries.id })
      .from(invoiceSeries)
      .where(
        and(eq(invoiceSeries.nodeId, t.venue.cfg.nodeId), eq(invoiceSeries.purpose, "corrective")),
      );
    const session = await loginWithPin(tx, {
      deviceId: t.venue.deviceId,
      personId: t.venue.adminId,
      pin: "1234",
    });
    await recordCorrection(tx, t.venue.backend, {
      operationDescription: "Restaurante",
      origin: t.venue.cfg.origin,
      nodeId: t.venue.cfg.nodeId,
      seriesId: brandSeriesId(series!.id),
      correctsSaleId: brandSaleId(saleId),
      total: "-2.42",
      lines: [
        {
          lineNo: 1,
          name: "Descuento",
          descriptions: { [t.venue.cfg.locale]: "Descuento" },
          quantity: "-1",
          unitPrice: "2.20",
          vatRate: "10.00",
          lineTotal: "-2.20",
        },
      ],
      clock: t.venue.clock,
      authz: { sessionId: session.id },
    });
  });
}

function payPart(
  party: { tabId: string },
  amount: string,
  method: "cash" | "card" = "cash",
  extra: Record<string, unknown> = {},
): Promise<Answer> {
  const tender =
    method === "cash" ? { method, tendered: amount } : { method, entry: "reader" as const };
  return inTx(t.venue, (tx) => readBillEditState(tx, party.tabId)).then((expectedEdit) =>
    send(t.venue.app, t.venue.cookie, "POST", `/api/working-orders/${party.tabId}/payments`, {
      submissionId: randomUUID(),
      expectedEdit,
      kind: "contribution",
      amount,
      ...tender,
      applied: amount,
      tip: "0.00",
      ...extra,
    }),
  );
}

/** A bill another box opened, which an emergency switch left for staff and whose old box then
 * returned the sale it issued for it, paid by card with a refund pending. */
async function soldByReturningBox(state: "open" | "placed"): Promise<string> {
  const billId = await t.counterOrder("open");
  const templateSaleId = (await issuedSaleOf(await t.counterOrder("placed", true))).id;
  const other = await inTx(t.venue, async (tx) => {
    const node = await seedNode(tx);
    await tx.update(workingOrders).set({ nodeId: node }).where(eq(workingOrders.id, billId));
    return node;
  });
  if (state === "placed")
    await placeOrder(
      {
        db: t.venue.db,
        backend: t.venue.backend,
        clock: t.venue.clock,
        admission: testTradingAdmission(),
      },
      t.venue.cfg,
      billId,
      t.venue.operatorId,
    );
  await inTx(t.venue, async (tx) => {
    await tx.update(workingOrders).set({ beforeRestore: true }).where(eq(workingOrders.id, billId));
    await seedReturnedCardSale(tx, {
      billId,
      nodeId: other,
      templateSaleId,
      deviceId: t.venue.deviceId,
      personId: t.venue.operatorId,
      issuedAt: RETURNED_ISSUED_AT,
      issuedOffsetMinutes: 120,
    });
  });
  return billId;
}

/** A counter bill another box opened and, when `issued`, invoiced on its own series; left for
 * staff as an emergency switch leaves the copy's bills, or as a planned handover leaves it. */
async function anotherBoxBill(
  state: "open" | "placed" | "issued",
  { leftForStaff }: { leftForStaff: boolean },
): Promise<string> {
  const template =
    state === "issued" ? await issuedSaleOf(await t.counterOrder("placed", true)) : null;
  const billId = await t.counterOrder("open");
  const other = await inTx(t.venue, async (tx) => {
    const node = await seedNode(tx);
    await tx.update(workingOrders).set({ nodeId: node }).where(eq(workingOrders.id, billId));
    return node;
  });
  if (state !== "open")
    await placeOrder(
      {
        db: t.venue.db,
        backend: t.venue.backend,
        clock: t.venue.clock,
        admission: testTradingAdmission(),
      },
      t.venue.cfg,
      billId,
      t.venue.operatorId,
    );
  await inTx(t.venue, async (tx) => {
    if (template !== null) {
      const [series] = await tx
        .insert(invoiceSeries)
        .values({ nodeId: other, code: `OLD-${billId}` })
        .returning({ id: invoiceSeries.id });
      await tx.insert(sales).values({
        ...template,
        id: randomUUID(),
        nodeId: other,
        seriesId: series!.id,
        invoiceNumber: 1,
        workingOrderId: billId,
      });
    }
    if (leftForStaff)
      await tx
        .update(workingOrders)
        .set({ beforeRestore: true })
        .where(eq(workingOrders.id, billId));
  });
  return billId;
}

/** 00:30 on 15 October in Madrid, still 14 October in UTC. */
const RETURNED_ISSUED_AT = "2026-10-14T22:30:00.000Z";

function soldByOldBox(billId: string) {
  return {
    code: "deferred_close.ineligible",
    params: {
      workingOrderId: billId,
      reason: "sold_by_old_box",
      invoiceNumber: `OLD-${billId}/1`,
      issuedOn: "2026-10-15",
    },
  };
}

async function foundOn(day: string, q: string): Promise<string[]> {
  const found = await inTx(t.venue, (tx) =>
    readFindTransactions(
      tx,
      parseTransactionsQuery(new URLSearchParams({ preset: "custom", from: day, to: day, q })),
    ),
  );
  return found.rows.map((row) => {
    if (row.invoiceNumber === null) throw new Error("Expected an invoiced transaction");
    return row.invoiceNumber;
  });
}

/** Pays `amount` of the bill, then gives `back` of it back through the refund route. */
async function payPartAndGiveBack(
  party: { tabId: string },
  amount: string,
  back: string,
  method: "cash" | "card" = "cash",
): Promise<Answer> {
  const paid = await payPart(party, amount, method);
  expect(paid.status).toBe(200);
  const paymentId = (paid.json.payment as { id: string }).id;
  const givenBack = await send(
    t.venue.app,
    t.venue.cookie,
    "POST",
    `/api/working-orders/${party.tabId}/payments/${paymentId}/refunds`,
    {
      submissionId: randomUUID(),
      appliedAmount: back,
      tipAmount: "0.00",
      reason: "Overcharged",
      override: { personId: t.venue.adminId, pin: "1234" },
    },
  );
  expect(givenBack.status, JSON.stringify(givenBack)).toBe(200);
  expect(givenBack.json).toMatchObject({ refund: { appliedAmount: back, state: "completed" } });
  return givenBack;
}

describe("closeBillDeferredTx refuses, before writing anything", () => {
  it("keeps a pay-first table round open when staff try to close it as Pay later", async () => {
    const { venue } = t;
    const { partyId, tabId } = await seatedWith(venue);
    await withTablePayFirst(venue, async () => {
      await inTx(venue, async (tx) => {
        const round = await priceTabRound(tx, venue.cfg, tabId, [
          { menuItemId: venue.offerFor("Steak"), quantity: "1" },
        ]);
        await insertTabRound(tx, venue.cfg, round, round.rows);
      });
      const request = await t.requestFor(tabId, "25.00", partyId);
      const declined = await refusedWithNothingWritten(() => t.close(request));
      expect(declined.code).toBe("bill.pay_before_send");
    });
  });

  it("a stopped disk, whether the route saw it or the state notes it", async () => {
    const billId = await t.counterOrder("placed");
    const request = await counterRequest(billId);

    const routed = await refusedWithNothingWritten(() =>
      t.close(request, t.depsWith({ diskBlockedBeforeQueue: true })),
    );
    const noted = await refusedWithNothingWritten(() =>
      t.close(request, t.depsWith({ disk: diskNoted(true) })),
    );

    for (const error of [routed, noted]) expect(error.code).toBe("storage.disk_full");
    const served = await t.close(request, t.depsWith({ disk: diskNoted(false) }));
    expect(served.workingOrderId).toBe(billId);
  });

  it("a bill that does not exist", async () => {
    const missing = randomUUID();
    const request = { ...(await counterRequest(await t.counterOrder("placed"))), id: missing };

    const error = await refusedWithNothingWritten(() => t.close(request));

    expect(error.code).toBe("working_order.not_open");
    expect(error.params).toEqual({ workingOrderId: missing });
  });

  it("a bill already paid in full the ordinary way", async () => {
    const billId = await t.counterOrder("placed", true);
    const request = await counterRequest(billId);
    expect(await cashPayment(t.venue, t.venue.cookie, billId, "20.00")).toMatchObject({
      status: 200,
    });

    const error = await refusedWithNothingWritten(() =>
      t.close({ ...request, expectedRevision: request.expectedRevision + 1 }),
    );

    expect(error).toMatchObject(ineligible(billId, "final_without_deferral"));
  });

  it("a bill whose receipt was paid and then made a full invoice", async () => {
    const billId = await t.counterOrder("open");
    const request = await counterRequest(billId);
    await seedReissuedReceipt(t.venue, billId);

    const error = await refusedWithNothingWritten(() => t.close(request));

    expect(error).toMatchObject(ineligible(billId, "final_without_deferral"));
  });

  it("a bill reopened in place", async () => {
    const billId = await t.counterOrder("placed", true);
    const reopened = await reopenInPlace(t.venue, billId);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);

    const error = await refusedWithNothingWritten(async () =>
      t.close(await counterRequest(billId)),
    );

    expect(error).toMatchObject({ code: "bill.reopened", params: { workingOrderId: billId } });
  });

  it("an abandoned bill", async () => {
    const billId = await t.counterOrder("open");
    await abandonHeldOrder({ db: t.venue.db }, t.venue.cfg, billId);

    const error = await refusedWithNothingWritten(async () =>
      t.close(await counterRequest(billId)),
    );

    expect(error).toMatchObject(ineligible(billId, "void"));
  });

  it("a stale revision", async () => {
    const billId = await t.counterOrder("placed");
    const request = await counterRequest(billId);

    const error = await refusedWithNothingWritten(() =>
      t.close({ ...request, expectedRevision: request.expectedRevision - 1 }),
    );

    expect(error.code).toBe("working_order.out_of_date");
    expect(error.params).toEqual({ workingOrderId: billId, revision: request.expectedRevision });
    expect(await inTx(t.venue, (tx) => readDeferredClosure(tx, billId))).toBeNull();
  });

  it("a stale bill edit, another person's draft, and the closer's own unsent dishes", async () => {
    const stale = await seatedWith(t.venue, "House salad");
    const staleRequest = await t.requestFor(stale.tabId, "12.00", stale.partyId);
    const taken = await seatedWith(t.venue, "House salad");
    const ownUnsent = await seatedWith(t.venue, "House salad");
    for (const [party, personId] of [
      [taken, t.venue.adminId],
      [ownUnsent, t.venue.operatorId],
    ] as const)
      await inTx(t.venue, async (tx) =>
        saveDraft(tx, party.partyId, personId, {
          billId: party.tabId,
          expectedEdit: await readBillEditState(tx, party.tabId),
          draftId: null,
          revision: 0,
          lines: [{ menuItemId: t.venue.offerFor(TORTE), quantity: "1" }],
        }),
      );

    const staleError = await refusedWithNothingWritten(() =>
      t.close({
        ...staleRequest,
        expectedEdit: { ...staleRequest.expectedEdit!, editorVersion: 99 },
      }),
    );
    const takenError = await refusedWithNothingWritten(async () =>
      t.close(await t.requestFor(taken.tabId, "12.00", taken.partyId)),
    );
    const unsentError = await refusedWithNothingWritten(async () =>
      t.close(await t.requestFor(ownUnsent.tabId, "12.00", ownUnsent.partyId)),
    );

    expect(staleError.code).toBe("draft.out_of_date");
    expect(takenError.code).toBe("draft.taken_over");
    expect(unsentError).toMatchObject({
      code: "bill.unsent_dishes",
      params: { billId: ownUnsent.tabId },
    });
    expect((await t.close(staleRequest)).workingOrderId).toBe(stale.tabId);
  });

  it("a bill whose card payment is still being taken", async () => {
    const billId = await t.counterOrder("open");
    await inTx(t.venue, (tx) => seedPendingCardPayment(tx, billId));

    const error = await refusedWithNothingWritten(async () =>
      t.close(await counterRequest(billId)),
    );

    expect(error.code).toBe("order.payment_in_flight");
    expect(error.params).toEqual({ workingOrderId: billId });
  });

  it("a bill with a card part payment whose refund is still pending", async () => {
    const party = await seatedWith(t.venue, "House salad");
    const paid = await payPart(party, "5.00", "card");
    expect(paid.status).toBe(200);
    const paymentId = (paid.json.payment as { id: string }).id;
    t.venue.card.scriptNextRefund({
      made: false,
      answer: { kind: "uncertain", reason: "timeout" },
    });
    const asked = await send(
      t.venue.app,
      t.venue.cookie,
      "POST",
      `/api/working-orders/${party.tabId}/payments/${paymentId}/refunds`,
      {
        submissionId: randomUUID(),
        appliedAmount: "2.00",
        tipAmount: "0.00",
        reason: "Overcharged",
        override: { personId: t.venue.adminId, pin: "1234" },
      },
    );
    expect(asked.json).toMatchObject({ refund: { state: "pending" } });

    const error = await refusedWithNothingWritten(async () =>
      t.close(await t.requestFor(party.tabId, "12.00", party.partyId)),
    );

    expect(error.code).toBe("bill.refund_in_progress");
    expect(await tendersOfBill(t.venue, party.tabId)).toEqual([]);
  });

  it("a bill an emergency switch or a restore left for staff, open, placed or issued, whichever box opened it, serving the same bills after a planned handover", async () => {
    const own = await t.counterOrder("placed");
    await inTx(t.venue, (tx) =>
      tx.update(workingOrders).set({ beforeRestore: true }).where(eq(workingOrders.id, own)),
    );
    const marked = [own];
    for (const state of ["open", "placed", "issued"] as const)
      marked.push(await anotherBoxBill(state, { leftForStaff: true }));
    for (const billId of marked) {
      const error = await refusedWithNothingWritten(async () =>
        t.close(await counterRequest(billId)),
      );

      expect(error.code).toBe("copied_bill.unanswered");
      expect(error.params).toEqual({ workingOrderId: billId });
    }

    for (const state of ["open", "placed", "issued"] as const) {
      const billId = await anotherBoxBill(state, { leftForStaff: false });
      const closed = await t.close(await counterRequest(billId));
      expect(closed).toMatchObject({ workingOrderId: billId, total: "18.00" });
    }
  });

  it("a bill an old box sold before it returned its records, open or placed, whose invoice Find a bill lists, serving a bill whose card advance a sale of its own records", async () => {
    for (const state of ["open", "placed"] as const) {
      const billId = await soldByReturningBox(state);

      const error = await refusedWithNothingWritten(async () =>
        t.close(await counterRequest(billId)),
      );

      expect(error).toMatchObject(soldByOldBox(billId));
      expect(error.params).toEqual(soldByOldBox(billId).params);
      expect(await foundOn("2026-10-15", `OLD-${billId}/1`)).toEqual([`OLD-${billId}/1`]);
      expect(await foundOn("2026-10-14", `OLD-${billId}/1`)).toEqual([]);
    }

    const advanced = await seatedWith(t.venue, "House salad");
    expect((await payPart(advanced, "5.00", "card", { ownReceipt: true })).status).toBe(200);
    const [advance] = await inTx(t.venue, (tx) =>
      tx
        .select({ saleId: payments.saleId, billPaymentId: payments.billPaymentId })
        .from(payments)
        .where(eq(payments.workingOrderId, advanced.tabId)),
    );
    expect(advance).toEqual({ saleId: expect.any(String), billPaymentId: expect.any(String) });
    const closed = await t.close(await t.requestFor(advanced.tabId, "12.00", advanced.partyId));
    expect(closed).toMatchObject({ workingOrderId: advanced.tabId, total: "7.00" });
  });

  it("a bill an old box sold that has since taken a part payment here", async () => {
    const billId = await soldByReturningBox("open");
    // As a normal answer leaves it, which a payment on a copied bill now waits for.
    await inTx(t.venue, (tx) =>
      tx.update(workingOrders).set({ beforeRestore: false }).where(eq(workingOrders.id, billId)),
    );
    expect((await payPart({ tabId: billId }, "5.00")).status).toBe(200);

    const error = await refusedWithNothingWritten(async () =>
      t.close(await counterRequest(billId)),
    );

    expect(error).toMatchObject(soldByOldBox(billId));
  });

  it("a bill whose whole-bill card charge no sale records yet", async () => {
    const billId = await t.counterOrder("placed");
    const at = "2026-10-16T12:00:00.000Z";
    await inTx(t.venue, (tx) =>
      tx.insert(payments).values({
        workingOrderId: billId,
        source: "device",
        deviceId: t.venue.deviceId,
        nodeId: t.venue.cfg.nodeId,
        provider: "recorded-provider",
        paymentRef: `unfiled-${billId}`,
        amount: 1800,
        state: "captured",
        settledAt: at,
        createdAt: at,
        updatedAt: at,
      }),
    );

    const error = await refusedWithNothingWritten(async () =>
      t.close(await counterRequest(billId)),
    );

    expect(error).toMatchObject({
      code: "order.payment_in_flight",
      params: { workingOrderId: billId },
    });
  });

  it("a request whose invoice type or total is not the bill's", async () => {
    const billId = await t.counterOrder("placed");
    const request = await counterRequest(billId);
    const conflict = { code: "deferred_close.conflict", params: { workingOrderId: billId } };

    const type = await refusedWithNothingWritten(() =>
      t.close({ ...request, invoiceType: "F1", recipient: RECIPIENT }),
    );
    const total = await refusedWithNothingWritten(() =>
      t.close({ ...request, expectedTotal: "17.99" }),
    );

    expect(type).toMatchObject(conflict);
    expect(total).toMatchObject(conflict);
    expect((await t.close(request)).total).toBe("18.00");
  });

  it("a bill whose total is not positive", async () => {
    const billId = await t.counterOrder("open");
    await inTx(t.venue, (tx) =>
      tx
        .update(workingOrderLines)
        .set({ unitPriceGross: 0 })
        .where(eq(workingOrderLines.workingOrderId, billId)),
    );

    const error = await refusedWithNothingWritten(async () =>
      t.close(await t.requestFor(billId, "0.00", null)),
    );

    expect(error).toMatchObject(ineligible(billId, "non_positive"));
  });
});

describe("closeBillDeferredTx refuses an issued invoice that is no longer whole", () => {
  it("one a corrective invoice has corrected", async () => {
    const billId = await t.counterOrder("placed", true);
    await correct((await issuedSaleOf(billId)).id);

    const error = await refusedWithNothingWritten(async () =>
      t.close(await counterRequest(billId)),
    );

    expect(error).toMatchObject(ineligible(billId, "correction"));
  });

  it("one a restatement changing its amounts has corrected, serving one whose customer's details alone were corrected, on its own invoice and filing nothing", async () => {
    const restated = await t.issuedFullInvoice();
    const corrective = await fileCorrectiveOf(
      t.venue,
      brandSaleId(restated.saleId),
      "2.00",
      await adminSessionOf(t.venue),
    );
    expect((await saleById(corrective)).restatesSaleId).not.toBeNull();

    const error = await refusedWithNothingWritten(async () =>
      t.close(await t.requestFor(restated.party.tabId, "12.00", restated.party.partyId)),
    );

    expect(error).toMatchObject(ineligible(restated.party.tabId, "correction"));
    const fixed = await t.issuedFullInvoice();
    const correction = await correctDetails(fixed.saleId);
    const filed = fiscalWrites(t.venue.db);
    await t.close(await t.requestFor(fixed.party.tabId, "12.00", fixed.party.partyId));
    expect(fiscalWrites(t.venue.db)).toEqual(filed);
    expect(await tendersOn([fixed.saleId, correction])).toEqual([
      { saleId: fixed.saleId, method: "deferred", amount: 1200 },
    ]);
  });

  it("one a restatement changing no figures has corrected for a reason other than its customer's details", async () => {
    const { party, saleId } = await t.issuedFullInvoice();
    const corrective = await inTx(t.venue, async (tx) => {
      const session = await loginWithPin(tx, {
        deviceId: t.venue.deviceId,
        personId: t.venue.adminId,
        pin: "1234",
      });
      const [series] = await tx
        .select({ id: invoiceSeries.id })
        .from(invoiceSeries)
        .where(
          and(
            eq(invoiceSeries.nodeId, t.venue.cfg.nodeId),
            eq(invoiceSeries.purpose, "full_corrective"),
          ),
        );
      const filed = await recordCorrection(tx, t.venue.backend, {
        operationDescription: "Restaurante",
        origin: t.venue.cfg.origin,
        nodeId: t.venue.cfg.nodeId,
        seriesId: brandSeriesId(series!.id),
        correctsSaleId: brandSaleId(saleId),
        fullInvoice: true,
        reason: "article_80",
        total: "0.00",
        lines: [],
        clock: t.venue.clock,
        authz: { sessionId: session.id },
      });
      return filed.saleId;
    });
    expect(await saleById(corrective)).toMatchObject({
      restatesSaleId: saleId,
      total: 0,
      vatBreakdown: [],
      correctionReason: "article_80",
      counterpartyLegalName: RECIPIENT.legalName,
    });

    const error = await refusedWithNothingWritten(async () =>
      t.close(await t.requestFor(party.tabId, "12.00", party.partyId)),
    );

    expect(error).toMatchObject(ineligible(party.tabId, "correction"));
  });

  it("one a correction by differences has corrected", async () => {
    const { party, saleId } = await t.issuedFullInvoice();
    const corrective = await seedFullInvoiceCorrection(t.venue, brandSaleId(saleId), "2.00", {
      sessionId: await adminSessionOf(t.venue),
    });
    expect(await saleById(corrective)).toMatchObject({
      correctsSaleId: saleId,
      restatesSaleId: null,
    });

    const error = await refusedWithNothingWritten(async () =>
      t.close(await t.requestFor(party.tabId, "12.00", party.partyId)),
    );

    expect(error).toMatchObject(ineligible(party.tabId, "correction"));
  });

  it("one moved to another customer whose new invoice a restatement changing its amounts has corrected, serving one whose new invoice's details alone were corrected, the paper after it being that correction", async () => {
    const restated = await t.issuedFullInvoice();
    const restatedInvoice = await moveTo(t, restated.saleId);
    await fileCorrectiveOf(
      t.venue,
      brandSaleId(restatedInvoice),
      "2.00",
      await adminSessionOf(t.venue),
    );

    const error = await refusedWithNothingWritten(async () =>
      t.close(await t.requestFor(restated.party.tabId, "12.00", restated.party.partyId)),
    );

    expect(error).toMatchObject(ineligible(restated.party.tabId, "correction"));
    const fixed = await t.issuedFullInvoice();
    const fixedInvoice = await moveTo(t, fixed.saleId);
    const correction = await correctCustomer(
      t.venue,
      fixedInvoice,
      { taxId: LIGHTHOUSE.taxId, legalName: "Lighthouse Supplies SL", countryCode: "ES" },
      LIGHTHOUSE.address,
    );
    await t.close(await t.requestFor(fixed.party.tabId, "12.00", fixed.party.partyId));
    expect(await tendersOn([fixed.saleId, fixedInvoice])).toEqual([
      { saleId: fixed.saleId, method: "deferred", amount: 1200 },
    ]);
    const ticket = await send(
      t.venue.app,
      t.venue.cookie,
      "GET",
      `/api/sales/${fixed.party.tabId}`,
    );
    expect(ticket.json.newestVersion).toEqual({
      saleId: correction,
      number: expect.stringMatching(/^FR\//u),
    });
  });

  it("one with a tender or a void", async () => {
    for (const reason of ["prior_tender", "void"] as const) {
      const billId = await t.counterOrder("placed", true);
      const saleId = (await issuedSaleOf(billId)).id;
      const at = new Date().toISOString();
      await inTx(t.venue, async (tx) => {
        if (reason === "prior_tender")
          await tx.insert(tenders).values({ saleId, method: "cash", amount: 500, settledAt: at });
        else await tx.insert(saleVoids).values({ saleId, reason: "Mistake", voidedAt: at });
      });

      const error = await refusedWithNothingWritten(async () =>
        t.close(await counterRequest(billId)),
      );

      expect(error).toMatchObject(ineligible(billId, reason));
    }
  });

  it("one already settled with nothing tendered, as only a zero invoice can be", async () => {
    const billId = await t.counterOrder("open");
    await inTx(t.venue, (tx) =>
      tx
        .update(workingOrderLines)
        .set({ unitPriceGross: 0 })
        .where(eq(workingOrderLines.workingOrderId, billId)),
    );
    await issueOrderInvoice(
      {
        db: t.venue.db,
        backend: t.venue.backend,
        clock: t.venue.clock,
        admission: testTradingAdmission(),
      },
      t.venue.cfg,
      billId,
      t.venue.operatorId,
    );
    const saleId = (await issuedSaleOf(billId)).id;
    await inTx(t.venue, (tx) =>
      tx.insert(saleSettlements).values({ saleId, settledAt: new Date().toISOString() }),
    );

    const error = await refusedWithNothingWritten(async () =>
      t.close(await t.requestFor(billId, "0.00", null)),
    );

    expect(error).toMatchObject(ineligible(billId, "final_without_deferral"));
  });

  it("a request naming another recipient than an issued full invoice froze, serving the same one", async () => {
    const { party } = await t.issuedFullInvoice();
    const request = await t.requestFor(party.tabId, "12.00", party.partyId);

    const error = await refusedWithNothingWritten(() =>
      t.close({
        ...request,
        recipient: { ...RECIPIENT, address: "3 Main Street, 28013 Madrid, Madrid" },
      }),
    );

    expect(error).toMatchObject({
      code: "deferred_close.conflict",
      params: { workingOrderId: party.tabId },
    });
    expect((await t.close(request)).saleId).toBe((await issuedSaleOf(party.tabId)).id);
  });

  it("a request naming another language than the invoice was filed in", async () => {
    const billId = await t.counterOrder("placed", true);

    const error = await refusedWithNothingWritten(async () =>
      t.close(await counterRequest(billId, { receiptLanguage: "en" })),
    );

    expect(error).toMatchObject({
      code: "deferred_close.conflict",
      params: { workingOrderId: billId },
    });
  });
});

describe("closeBillDeferredTx compares the staged invoice choice", () => {
  async function stagedF1() {
    const party = await seatedWith(t.venue, "House salad");
    await setOrderInvoiceChoice(t.venue.db, t.venue.backend, t.venue.cfg, party.tabId, {
      revision: await inTx(t.venue, (tx) => readOrderRevision(tx, party.tabId)),
      invoiceType: "F1",
      recipient: RECIPIENT,
    });
    await inTx(t.venue, (tx) =>
      tx
        .update(workingOrders)
        .set({
          invoiceDelivery: { medium: "a4", pagePrinterId: printerId, personId: t.venue.adminId },
        })
        .where(eq(workingOrders.id, party.tabId)),
    );
    return party;
  }
  const printerId = randomUUID();

  it.each([
    ["recipient", { recipient: { ...RECIPIENT, legalName: "Other Customer SL" } }],
    ["missing recipient", { recipient: null }],
    ["delivery", { delivery: { medium: "a4", pagePrinterId: randomUUID() } }],
    ["delivery medium", { delivery: { medium: "receipt" } }],
    ["no delivery", { delivery: null }],
    ["language", { receiptLanguage: "en" }],
  ] as const)("refuses a request with another %s", async (_name, over) => {
    const party = await stagedF1();
    const request = await t.requestFor(party.tabId, "12.00", party.partyId, {
      delivery: { medium: "a4", pagePrinterId: printerId },
      ...over,
    });

    const error = await refusedWithNothingWritten(() => t.close(request));

    expect(error).toMatchObject({
      code: "deferred_close.conflict",
      params: { workingOrderId: party.tabId },
    });
  });

  it("serves the staged choice, whoever staged its delivery", async () => {
    const party = await stagedF1();
    const request = await t.requestFor(party.tabId, "12.00", party.partyId, {
      delivery: { medium: "a4", pagePrinterId: printerId.toUpperCase() },
    });

    expect((await t.close(request)).workingOrderId).toBe(party.tabId);
  });

  it("refuses a recipient on a simplified invoice, and serves a staged receipt language", async () => {
    const billId = await t.counterOrder("open");
    await setOrderReceiptLanguage(t.venue.db, billId, {
      revision: await inTx(t.venue, (tx) => readOrderRevision(tx, billId)),
      language: t.venue.cfg.locale,
    });
    await inTx(t.venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ invoiceDelivery: { medium: "receipt" } })
        .where(eq(workingOrders.id, billId)),
    );
    const request = await counterRequest(billId, { delivery: { medium: "receipt" } });

    const error = await refusedWithNothingWritten(() =>
      t.close({ ...request, recipient: RECIPIENT }),
    );

    expect(error.code).toBe("deferred_close.conflict");
    expect((await t.close(request)).workingOrderId).toBe(billId);
  });
});

describe("closeBillDeferredTx on a bill holding part payments", () => {
  it("settles an invoice already issued with the card part payment and its tip, defers the rest, and links the card to the sale", async () => {
    const party = await seatedWith(t.venue, "House salad");
    await issueOrderInvoice(
      {
        db: t.venue.db,
        backend: t.venue.backend,
        clock: t.venue.clock,
        admission: testTradingAdmission(),
      },
      t.venue.cfg,
      party.tabId,
      t.venue.operatorId,
    );
    const { id: saleId } = await issuedSaleOf(party.tabId);
    await setTipsForTest(t.venue.db, true);
    onTestFinished(() => setTipsForTest(t.venue.db, false));
    const tipped = await payPart(party, "5.00", "card", { addedTip: "1.00", tip: "1.00" });
    expect(tipped.status, JSON.stringify(tipped.json)).toBe(200);

    const closed = await t.close(await t.requestFor(party.tabId, "12.00", party.partyId));

    expect(closed.saleId).toBe(saleId);
    expect(await tendersOfBill(t.venue, party.tabId)).toEqual([
      expect.objectContaining({ method: "card", amount: 600, tip: 100 }),
      expect.objectContaining({ method: "deferred", amount: 700, tip: 0 }),
    ]);
    expect(
      await inTx(t.venue, (tx) =>
        tx
          .select({ saleId: payments.saleId })
          .from(payments)
          .where(eq(payments.workingOrderId, party.tabId)),
      ),
    ).toEqual([{ saleId }]);
  });

  it("takes an advance off the invoice and settles it with the plain part payment and the rest deferred, against the meal's total", async () => {
    const party = await seatedWith(t.venue, "House salad");
    expect((await payPart(party, "5.00", "card", { ownReceipt: true })).status).toBe(200);
    expect((await payPart(party, "3.00")).status).toBe(200);

    const closed = await t.close(await t.requestFor(party.tabId, "12.00", party.partyId));

    expect((await saleById(closed.saleId)).total).toBe(700);
    expect(await tendersOn([closed.saleId])).toEqual([
      { saleId: closed.saleId, method: "cash", amount: 300 },
      { saleId: closed.saleId, method: "deferred", amount: 400 },
    ]);
  });

  it("a bill still holding money from an earlier part payment keeps it and owes the rest, as one whose payments were all declined or given back in full owes it all", async () => {
    const held = await seatedWith(t.venue, "House salad");
    expect((await payPart(held, "5.00")).status).toBe(200);
    const partlyBack = await seatedWith(t.venue, "House salad");
    await payPartAndGiveBack(partlyBack, "5.00", "2.00");

    for (const [party, kept] of [
      [held, 500],
      [partlyBack, 300],
    ] as const) {
      const closed = await t.close(await t.requestFor(party.tabId, "12.00", party.partyId));
      expect((await saleById(closed.saleId)).total).toBe(1200);
      expect(await tendersOfBill(t.venue, party.tabId)).toEqual([
        {
          method: "cash",
          amount: kept,
          tip: 0,
          billPaymentId: expect.any(String),
          saleDeviceId: t.venue.cfg.origin.deviceId,
        },
        {
          method: "deferred",
          amount: 1200 - kept,
          tip: 0,
          billPaymentId: null,
          saleDeviceId: t.venue.cfg.origin.deviceId,
        },
      ]);
    }

    const declined = await seatedWith(t.venue, "House salad");
    t.venue.card.failNextCollect();
    expect((await payPart(declined, "12.00", "card")).json).toMatchObject({
      outcome: "declined",
      payment: { state: "failed" },
      balance: { received: "0.00", reserved: "0.00" },
    });
    const cashBack = await seatedWith(t.venue, "House salad");
    expect((await payPartAndGiveBack(cashBack, "5.00", "5.00")).json).toMatchObject({
      balance: { received: "0.00" },
    });
    const cardBack = await seatedWith(t.venue, "House salad");
    await payPartAndGiveBack(cardBack, "5.00", "5.00", "card");

    for (const party of [declined, cashBack, cardBack]) {
      const closed = await t.close(await t.requestFor(party.tabId, "12.00", party.partyId));
      expect(closed.workingOrderId).toBe(party.tabId);
      expect(await tendersOfBill(t.venue, party.tabId)).toEqual([
        {
          method: "deferred",
          amount: 1200,
          tip: 0,
          billPaymentId: null,
          saleDeviceId: t.venue.cfg.origin.deviceId,
        },
      ]);
    }
    const { id: cardSaleId } = await issuedSaleOf(cardBack.tabId);
    expect(
      await inTx(t.venue, (tx) =>
        tx
          .select({ state: payments.state, saleId: payments.saleId })
          .from(payments)
          .where(eq(payments.workingOrderId, cardBack.tabId)),
      ),
    ).toEqual([{ state: "refunded", saleId: cardSaleId }]);
  });

  it("refuses a bill its part payments already cover, issuing nothing", async () => {
    const party = await seatedWith(t.venue, "House salad");
    expect((await payPart(party, "5.00")).status).toBe(200);
    await inTx(t.venue, (tx) =>
      tx
        .update(workingOrderLines)
        .set({ unitPriceGross: 300 })
        .where(eq(workingOrderLines.workingOrderId, party.tabId)),
    );

    const error = await refusedWithNothingWritten(async () =>
      t.close(await t.requestFor(party.tabId, "3.00", party.partyId)),
    );

    expect(error).toMatchObject(ineligible(party.tabId, "non_positive"));
  });
});

function diskNoted(noted: boolean) {
  return {
    noteRefused: () => {},
    noted: () => noted,
    full: () => Promise.resolve(noted),
    since: () => (noted ? new Date() : null),
  };
}

it("refuses Pay later without issuing a receipt for a saved Counter addition", async () => {
  const { venue, counterZone } = t;
  const set = (mode: "ticket_then_pay" | null) =>
    inTx(venue, (tx) => setZoneSalePolicyOverride(tx, counterZone, "paidWhen", mode));
  await set("ticket_then_pay");
  onTestFinished(() => set(null));
  const id = await t.counterOrder("placed");
  await inTx(venue, (tx) =>
    saveCounterAddition(tx, venue, venue.operatorId, id, venue.offerFor(TORTE)),
  );
  const request = await t.requestFor(id, "36.00", null);
  expect(await refusedWithNothingWritten(() => t.close(request))).toMatchObject({
    code: "bill.unsent_dishes",
  });
});
