import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { and, eq, isNull, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  billPayments,
  deviceProfiles,
  invoiceSeries,
  sales,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { createAdjustmentReason } from "@waitron/adjustments";
import { recordCorrection } from "@waitron/core";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { loginWithPin, startManagementSession } from "@waitron/identity";
import { validateCapabilities } from "@waitron/layouts";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { venueFiscalSelection } from "@waitron/provisioning";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { saleId as brandSaleId, seriesId as brandSeriesId } from "@waitron/shared";
import { ALL_MODULES } from "./modules.js";
import { mountVenueSettingsApi } from "./venue-settings-api.js";
import { readOrderRevision } from "./working-order-context.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { holdDiscount } from "./testing/bill-discounts.js";
import { inTx, partyRevisionOf, seatedWith, send } from "./testing/bill-venue.js";
import { correctCustomer } from "./testing/customer-fix.js";
import { RECIPIENT, deferredCloseVenue } from "./testing/deferred-close-fixture.js";
import { payPart } from "./testing/full-invoice-give-back.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { placeOrder, setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { readDeferredCloseOffer } from "./deferred-close.js";
import type { CloseDeferredRequest } from "./deferred-close-types.js";
import "./errors.js";

type CloseFacts = NonNullable<Awaited<ReturnType<typeof readDeferredCloseOffer>>>;

const store = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

type Kit = Awaited<ReturnType<typeof deferredCloseVenue>>;

async function allowCloseDeferred(t: Kit): Promise<void> {
  await inTx(t.venue, async (tx) => {
    for (const profile of await tx.select().from(deviceProfiles))
      await tx
        .update(deviceProfiles)
        .set({ capabilities: [...validateCapabilities(profile.capabilities), "close-deferred"] })
        .where(eq(deviceProfiles.id, profile.id));
  });
}

type Party = Awaited<ReturnType<typeof seatedWith>>;

/** The party's guests leave without paying the bill, which closes the party. */
async function departed(t: Kit, party: Party): Promise<void> {
  const left = await send(
    t.venue.app,
    t.venue.cookie,
    "POST",
    `/api/parties/${party.partyId}/unpaid-departure`,
    {
      billId: party.tabId,
      expectedPartyRevision: await partyRevisionOf(t.venue, party.tabId),
      reason: "Left without paying",
      override: { personId: t.venue.adminId, pin: "1234" },
    },
  );
  expect(left.status, JSON.stringify(left.json)).toBe(200);
}

/** Holds 33.33% off the whole of `billId`, which takes 6.00 off an 18.00 bill. */
async function holdThirdOff(t: Kit, billId: string): Promise<void> {
  await inTx(t.venue, async (tx) => {
    const complaint = (await createAdjustmentReason(tx, REASONS.complaint)).id;
    await holdDiscount(
      tx,
      { reasonId: { complaint }, staffId: t.venue.operatorId },
      { workingOrderId: billId, percentBp: 3333 },
    );
  });
}

/** Posts the request staff would send for the bill as it stands now, as the till sends it. */
async function closeDeferredAsRequested(t: Kit, billId: string, total: string, edit: unknown) {
  const body: Record<string, unknown> = {
    ...(await t.requestFor(billId, total, null, {
      expectedEdit: edit as CloseDeferredRequest["expectedEdit"],
    })),
  };
  delete body.id;
  return send(
    t.venue.app,
    t.venue.cookie,
    "POST",
    `/api/working-orders/${billId}/close-deferred`,
    body,
  );
}

async function closeDeferred(t: Kit, billId: string, facts: CloseFacts, edit: unknown) {
  return send(t.venue.app, t.venue.cookie, "POST", `/api/working-orders/${billId}/close-deferred`, {
    submissionId: randomUUID(),
    expectedRevision: facts.revision,
    expectedEdit: edit,
    expectedTotal: facts.total,
    invoiceType: facts.invoiceType,
    recipient: facts.recipient,
    receiptLanguage: facts.receiptLanguage,
    delivery: facts.invoiceDelivery ?? null,
    partyFinish: null,
  });
}

/** Files a corrective invoice taking 1.10 off the bill's invoice. */
async function correctInvoice(t: Kit, billId: string): Promise<void> {
  await inTx(t.venue, async (tx) => {
    const [invoice] = await tx
      .select({ id: sales.id })
      .from(sales)
      .where(and(eq(sales.workingOrderId, billId), isNull(sales.correctsSaleId)));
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
      operationDescription: "Restaurant",
      origin: t.venue.cfg.origin,
      nodeId: t.venue.cfg.nodeId,
      seriesId: brandSeriesId(series!.id),
      correctsSaleId: brandSaleId(invoice!.id),
      total: "-1.10",
      lines: [
        {
          lineNo: 1,
          name: "Discount",
          descriptions: { [t.venue.cfg.locale]: "Discount" },
          quantity: "-1",
          unitPrice: "1.00",
          vatRate: "10.00",
          lineTotal: "-1.00",
        },
      ],
      clock: t.venue.clock,
      authz: { sessionId: session.id },
    });
  });
}

/** A full invoice, delivered by email, whose guests left without paying. */
async function leftUnpaidFullInvoice(t: Kit): Promise<string> {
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
        invoiceDelivery: {
          medium: "email",
          recipient: "customer@example.com",
          personId: t.venue.operatorId,
        },
      })
      .where(eq(workingOrders.id, party.tabId)),
  );
  await departed(t, party);
  return party.tabId;
}

describe("GET /api/bills/:id's close facts", () => {
  it("are read only by a device whose profile may close the bill as deferred", async () => {
    const t = await deferredCloseVenue(store.db);
    const billId = await leftUnpaidFullInvoice(t);

    const without = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${billId}`);
    expect(without.status).toBe(200);
    expect(without.json).toMatchObject({
      workingOrderId: billId,
      collectionStatus: "left_without_paying",
      close: null,
    });

    await allowCloseDeferred(t);
    const withIt = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${billId}`);
    expect(withIt.status).toBe(200);
    expect(withIt.json.close).toMatchObject({
      total: "12.00",
      invoiceType: "F1",
      recipient: { taxId: RECIPIENT.taxId, address: RECIPIENT.address },
      invoiceDelivery: { medium: "email", recipient: "customer@example.com" },
    });
  });

  it("are offered on an issued bill waiting for payment, and a close sent from them closes it", async () => {
    const t = await deferredCloseVenue(store.db);
    await allowCloseDeferred(t);
    const party = await seatedWith(t.venue, "House salad");
    await printOrderForTest(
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

    const read = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${party.tabId}`);
    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({
      collectionStatus: "waiting_for_payment",
      close: { total: "12.00", invoiceType: "F2", recipient: null },
    });
    const closed = await closeDeferred(
      t,
      party.tabId,
      read.json.close as CloseFacts,
      read.json.edit,
    );
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    expect(closed.json).toMatchObject({ classification: "deferred_payment", total: "12.00" });
    expect(
      t.venue.db.all(
        sql`select t.method, t.amount from tenders t join sales s on s.id = t.sale_id
            where s.working_order_id = ${party.tabId}`,
      ),
    ).toEqual([{ method: "deferred", amount: 1200 }]);
  });
});

describe("GET /api/bills/:id's close facts on a placed Counter bill not yet invoiced", () => {
  it("name the invoice the close would issue, and the close sent from them twice issues it once", async () => {
    const t = await deferredCloseVenue(store.db);
    await allowCloseDeferred(t);
    const billId = await t.counterOrder("open");
    await setOrderInvoiceChoice(t.venue.db, t.venue.backend, t.venue.cfg, billId, {
      revision: await inTx(t.venue, (tx) => readOrderRevision(tx, billId)),
      invoiceType: "F1",
      recipient: RECIPIENT,
    });
    await inTx(t.venue, (tx) =>
      tx
        .update(workingOrders)
        .set({
          invoiceDelivery: {
            medium: "email",
            recipient: "customer@example.com",
            personId: t.venue.operatorId,
          },
        })
        .where(eq(workingOrders.id, billId)),
    );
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

    const read = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${billId}`);

    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({
      orderStatus: "placed",
      partyId: null,
      invoiceNumber: null,
      close: {
        total: "18.00",
        invoiceType: "F1",
        recipient: { taxId: RECIPIENT.taxId, legalName: RECIPIENT.legalName },
        receiptLanguage: t.venue.cfg.locale,
        invoiceDelivery: { medium: "email", recipient: "customer@example.com" },
      },
    });
    const facts = read.json.close as CloseFacts;
    const first = await closeDeferred(t, billId, facts, read.json.edit);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const again = await closeDeferred(t, billId, facts, read.json.edit);
    expect(again.status, JSON.stringify(again.json)).toBe(200);

    expect(again.json).toMatchObject({
      classification: "deferred_payment",
      saleId: first.json.saleId,
      invoiceNumber: first.json.invoiceNumber,
      total: "18.00",
    });
    expect(
      t.venue.db.all(
        sql`select r.tipo_factura from verifactu_records r join sales s on s.id = r.sale_id
            where s.working_order_id = ${billId}`,
      ),
    ).toEqual([{ tipo_factura: "F1" }]);
    expect(
      t.venue.db.all(
        sql`select t.method, t.amount from tenders t join sales s on s.id = t.sale_id
            where s.working_order_id = ${billId}`,
      ),
    ).toEqual([{ method: "deferred", amount: 1800 }]);
  });

  it("name what the invoice would issue once a deposit with its own receipt is taken off, and a close from them closes the bill", async () => {
    const t = await deferredCloseVenue(store.db);
    await allowCloseDeferred(t);
    const billId = await t.counterOrder("placed");
    await payPart(t.venue, billId, { cash: "5.00" }, { ownReceipt: true });

    const read = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${billId}`);

    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({ invoiceNumber: null, close: { total: "13.00" } });
    const closed = await closeDeferred(t, billId, read.json.close as CloseFacts, read.json.edit);
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    expect(closed.json).toMatchObject({ classification: "deferred_payment", total: "13.00" });
  });

  it("name what the invoice would issue once a held discount on the bill is taken off, and a close from them closes the bill", async () => {
    const t = await deferredCloseVenue(store.db);
    await allowCloseDeferred(t);
    const billId = await t.counterOrder("placed");
    await holdThirdOff(t, billId);

    const read = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${billId}`);

    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({ invoiceNumber: null, close: { total: "12.00" } });
    const closed = await closeDeferred(t, billId, read.json.close as CloseFacts, read.json.edit);
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    expect(closed.json).toMatchObject({ classification: "deferred_payment", total: "12.00" });
  });

  it("take off both a held discount and a deposit with its own receipt, and a close from them closes the bill", async () => {
    const t = await deferredCloseVenue(store.db);
    await allowCloseDeferred(t);
    const billId = await t.counterOrder("placed");
    await holdThirdOff(t, billId);
    await payPart(t.venue, billId, { cash: "5.00" }, { ownReceipt: true });

    const read = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${billId}`);

    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({ invoiceNumber: null, close: { total: "7.00" } });
    const closed = await closeDeferred(t, billId, read.json.close as CloseFacts, read.json.edit);
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    expect(closed.json).toMatchObject({ classification: "deferred_payment", total: "7.00" });
  });

  it("are not read for a device whose profile may not close the bill as deferred", async () => {
    const t = await deferredCloseVenue(store.db);
    const billId = await t.counterOrder("placed");

    const read = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${billId}`);

    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({ orderStatus: "placed", close: null });
  });

  it("are not read for an open Counter bill, which Find a bill opens on the Counter", async () => {
    const t = await deferredCloseVenue(store.db);
    await allowCloseDeferred(t);
    const billId = await t.counterOrder("open");

    const read = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${billId}`);

    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({ orderStatus: "open", close: null });
  });
});

describe("GET /api/bills/:id's party state", () => {
  it("says a left-unpaid table bill's party has closed, which Reopen bill then needs a table for", async () => {
    const t = await deferredCloseVenue(store.db);
    const billId = await leftUnpaidFullInvoice(t);

    const read = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${billId}`);
    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({ collectionStatus: "left_without_paying", partyClosed: true });
  });

  it("leaves it out for an issued bill whose guests have not left", async () => {
    const t = await deferredCloseVenue(store.db);
    const party = await seatedWith(t.venue, "House salad");
    await printOrderForTest(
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

    const read = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${party.tabId}`);
    expect(read.status).toBe(200);
    expect(read.json).not.toHaveProperty("partyClosed");
  });
});

describe("GET /api/bills/:id on a printed bill holding money whose guests left it unpaid", () => {
  /** House salad (12.00) with `paid` on it, printed, then left unpaid, which closes its party. */
  async function leftUnpaidHolding(t: Kit, paid: "deposit" | "part"): Promise<Party> {
    const party = await seatedWith(t.venue, "House salad");
    await payPart(
      t.venue,
      party.tabId,
      { cash: "5.00" },
      paid === "deposit" ? { ownReceipt: true } : {},
    );
    await print(t, party);
    await departed(t, party);
    return party;
  }

  async function print(t: Kit, party: Party): Promise<void> {
    await printOrderForTest(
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
  }

  it("offers a bill whose deposit its receipt took off for collection, with the close Defer payment takes, once its party has closed", async () => {
    const t = await deferredCloseVenue(store.db);
    await allowCloseDeferred(t);
    const party = await leftUnpaidHolding(t, "deposit");

    const read = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${party.tabId}`);

    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({
      collectionStatus: "left_without_paying",
      partyClosed: true,
      paid: "5.00",
      stillOwed: "7.00",
      close: { total: "7.00" },
    });
    const closed = await closeDeferred(
      t,
      party.tabId,
      read.json.close as CloseFacts,
      read.json.edit,
    );
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    expect(closed.json).toMatchObject({ classification: "deferred_payment", total: "7.00" });
  });

  it("offers no close on a bill whose deposit its receipt took off once a corrective invoice has corrected it, which Defer payment refuses", async () => {
    const t = await deferredCloseVenue(store.db);
    await allowCloseDeferred(t);
    const party = await leftUnpaidHolding(t, "deposit");
    await correctInvoice(t, party.tabId);

    const read = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${party.tabId}`);

    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({
      collectionStatus: "left_without_paying",
      partyClosed: true,
      stillOwed: "5.90",
      close: null,
    });
    const refused = await closeDeferredAsRequested(t, party.tabId, "7.00", read.json.edit);
    expect(refused.status, JSON.stringify(refused.json)).toBe(409);
    expect(refused.json).toMatchObject({
      code: "deferred_close.ineligible",
      params: { reason: "correction" },
    });
  });

  it("offers a part-paid bill for collection once its party has closed, with no close, which Defer payment refuses", async () => {
    const t = await deferredCloseVenue(store.db);
    await allowCloseDeferred(t);
    const party = await leftUnpaidHolding(t, "part");

    const read = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${party.tabId}`);

    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({
      collectionStatus: "left_without_paying",
      partyClosed: true,
      paid: "5.00",
      stillOwed: "7.00",
      close: null,
    });
    const refused = await closeDeferredAsRequested(t, party.tabId, "12.00", read.json.edit);
    expect(refused.status, JSON.stringify(refused.json)).toBe(409);
    expect(refused.json).toMatchObject({
      code: "deferred_close.ineligible",
      params: { reason: "prior_payment" },
    });
  });

  it("keeps collection from a printed part-paid bill whose guests are still seated, and from a left-unpaid bill a payment is still pending on", async () => {
    const t = await deferredCloseVenue(store.db);
    await allowCloseDeferred(t);
    const seated = await seatedWith(t.venue, "House salad");
    await payPart(t.venue, seated.tabId, { cash: "5.00" });
    await print(t, seated);
    const pending = await seatedWith(t.venue, "House salad");
    await print(t, pending);
    await departed(t, pending);
    await inTx(t.venue, (tx) =>
      tx.insert(billPayments).values({
        workingOrderId: pending.tabId,
        submissionId: randomUUID(),
        fingerprint: "f",
        kind: "contribution",
        method: "cash",
        applied: 100,
        tip: 0,
        tendered: 100,
        state: "pending",
        requestedBy: t.venue.operatorId,
        ...t.venue.cfg.origin,
      }),
    );

    for (const billId of [seated.tabId, pending.tabId]) {
      const read = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${billId}`);
      expect(read.status).toBe(200);
      expect(read.json).toMatchObject({ collectionStatus: null, close: null });
      expect(read.json).not.toHaveProperty("partyClosed");
    }
  });
});

describe("GET /api/bills/:id, then close-deferred from what it read", () => {
  it("offers the close on a left-unpaid full invoice whose customer's details were corrected, and the paper after it is the correction", async () => {
    const t = await deferredCloseVenue(store.db);
    await allowCloseDeferred(t);
    const billId = await leftUnpaidFullInvoice(t);
    const [invoice] = t.venue.db.all<{ id: string }>(
      sql`select id from sales where working_order_id = ${billId}`,
    );
    const correction = await correctCustomer(
      t.venue,
      invoice!.id,
      { taxId: RECIPIENT.taxId, legalName: "Harbour Foods SL", countryCode: "ES" },
      RECIPIENT.address,
    );

    const read = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${billId}`);

    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({
      close: { total: "12.00", latestCustomer: "Harbour Foods SL", recipient: RECIPIENT },
    });
    const closed = await closeDeferred(t, billId, read.json.close as CloseFacts, read.json.edit);
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    const ticket = await send(t.venue.app, t.venue.cookie, "GET", `/api/sales/${billId}`);
    expect(ticket.json).toMatchObject({
      invoiceNumber: expect.stringMatching(/^F\//u),
      newestVersion: { saleId: correction, number: expect.stringMatching(/^FR\//u) },
    });
  });

  it("closes a left-unpaid full invoice from the read's values after the venue's language changed", async () => {
    const t = await deferredCloseVenue(store.db);
    await allowCloseDeferred(t);
    const billId = await leftUnpaidFullInvoice(t);
    const [stored] = t.venue.db.all<{ locale: string }>(
      sql`select locale from sales where working_order_id = ${billId}`,
    );
    expect(stored!.locale).toBe(t.venue.cfg.locale);
    expect(stored!.locale).not.toBe("gl-ES");

    const settings = new Hono();
    mountVenueSettingsApi(
      settings,
      { db: t.venue.db, fiscal: venueFiscalSelection(ALL_MODULES, "ES-common").contribution! },
      () => {},
    );
    const session = await withTransaction(t.venue.db, (tx) =>
      startManagementSession(tx, { method: "password", personId: t.venue.adminId }),
    );
    const changed = await send(
      settings,
      `${MANAGEMENT_COOKIE}=${session.token}`,
      "PUT",
      "/management-api/venue-languages",
      { receiptLanguage: { expected: stored!.locale, value: "gl-ES" } },
    );
    expect(changed.status, JSON.stringify(changed.json)).toBe(200);
    const read = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${billId}`);
    expect(read.status).toBe(200);
    const facts = read.json.close as CloseFacts;
    expect(facts.receiptLanguage).toBe(stored!.locale);

    const answer = await closeDeferred(t, billId, facts, read.json.edit);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      classification: "deferred_payment",
      workingOrderId: billId,
      total: "12.00",
    });
  });
});
