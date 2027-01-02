import { desc, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Transaction } from "../client.js";
import { checkFailed, refusalOn, restrictRefused, triggerRaised } from "../constraint-target.js";
import { CORE_MIGRATIONS } from "../migrations.js";
import { FOREIGN_KEY_VIOLATION, UNIQUE_VIOLATION } from "../sql-state.js";
import { isRefusal } from "../unique-violation.js";
import { withTransaction } from "../tenancy.js";
import { captureError } from "../testing/errors.js";
import { seedDevice, seedNode, seedPerson, seedVenue, seedWorkingOrder } from "../testing/seed.js";
import { useVenueDb } from "../testing/venue-db.js";
import {
  BILL_PAYMENT_CHANGE_REFUSAL,
  BILL_PAYMENT_DELETE_REFUSAL,
  BILL_PAYMENT_INVOICE_CUSTOMER_REFUSAL,
  BILL_PAYMENT_INVOICE_DELIVERY_REFUSAL,
  BILL_PAYMENT_INVOICE_OWN_RECEIPT_REFUSAL,
  BILL_PAYMENT_INVOICE_TYPE_REFUSAL,
  REFUND_CHANGE_REFUSAL,
  REFUND_DELETE_REFUSAL,
} from "../trigger-refusals.js";
import { billAdvances } from "./bill-advances.js";
import { billPayments } from "./bill-payments.js";
import { billReopenings } from "./bill-reopenings.js";
import { newId } from "./columns.js";
import { invoiceCorrections } from "./invoice-corrections.js";
import { orderAmendments } from "./order-amendments.js";
import { refunds } from "./refunds.js";
import { drawerOpens } from "./drawer-opens.js";
import { persons } from "./identity/persons.js";
import { printers } from "./printers.js";
import { invoiceDeliveries } from "./invoice-deliveries.js";
import { sales, saleSettlements, tenders } from "./sales.js";
import { invoiceSeries } from "./series.js";

/**
 * What this file does NOT check: that the product's writers keep the bill invariant (design §4.4) —
 * no trigger does, because the bill's total is computed by the pricing code, not stored.
 */

/** An order opened from the dashboard, needing no device. */
const DASHBOARD = { source: "dashboard", deviceId: null } as const;
const PERSON = "cccccccc-0000-4000-8000-000000000001";
const MANAGER = "cccccccc-0000-4000-8000-000000000002";
const AT = "2026-09-27T12:00:00.000Z";
const LATER = "2026-09-27T12:05:00.000Z";

let nodeId = "";
let deviceId = "";
let device2 = "";
let seriesId = "";
let billId = "";
let otherBillId = "";
let nextSubmission = 0;
let nextInvoice = 0;

describe("bill payments: the two tables, their checks and their triggers", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], resetPerTest: false });

  function inTx<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
    return withTransaction(suite.db, fn);
  }

  beforeAll(async () => {
    const db = suite.db;
    await seedPerson(db, { id: PERSON, displayName: "Cashier" });
    await seedPerson(db, { id: MANAGER, displayName: "Manager" });
    await seedVenue(db, {
      name: "Loc",
      invoiceLocales: ["es"],
    });
    nodeId = await seedNode(db);
    ({ deviceId } = await seedDevice(db));
    ({ deviceId: device2 } = await seedDevice(db));
    const [series] = await db
      .insert(invoiceSeries)
      .values({ nodeId, code: "FA", purpose: "standard" })
      .returning({ id: invoiceSeries.id });
    seriesId = series!.id;
    const orders = [
      await seedWorkingOrder(db, {
        ...DASHBOARD,
        nodeId,
        orderNumber: 1,
        status: "open",
        openedAt: AT,
      }),
      await seedWorkingOrder(db, {
        ...DASHBOARD,
        nodeId,
        orderNumber: 2,
        status: "open",
        openedAt: AT,
      }),
    ];
    billId = orders[0]!.id;
    otherBillId = orders[1]!.id;
  });

  type PaymentValues = typeof billPayments.$inferInsert;
  type RefundValues = typeof refunds.$inferInsert;

  function paymentValues(overrides: Partial<PaymentValues> = {}): PaymentValues {
    nextSubmission += 1;
    return {
      workingOrderId: billId,
      submissionId: `submission-${nextSubmission}`,
      fingerprint: "fingerprint",
      kind: "contribution",
      method: "card",
      applied: 1000,
      tip: 0,
      state: "pending",
      requestedBy: PERSON,
      source: "device",
      deviceId,
      ...overrides,
    };
  }

  async function insertPayment(overrides: Partial<PaymentValues> = {}): Promise<string> {
    const [row] = await inTx((tx) =>
      tx.insert(billPayments).values(paymentValues(overrides)).returning({ id: billPayments.id }),
    );
    return row!.id;
  }

  it("only a customer pays without a staff member, on an order with no device", async () => {
    const origin = { source: "customer", deviceId: null } as const;
    const order = await seedWorkingOrder(suite.db, {
      ...origin,
      nodeId,
      orderNumber: 3,
      status: "open",
      openedAt: AT,
    });
    const payment = { ...origin, workingOrderId: order.id, requestedBy: null };
    const id = await insertPayment(payment);
    expect(
      await suite.db
        .select({ source: billPayments.source, requestedBy: billPayments.requestedBy })
        .from(billPayments)
        .where(eq(billPayments.id, id)),
    ).toEqual([{ source: "customer", requestedBy: null }]);
    for (const invalid of [
      { ...payment, requestedBy: PERSON },
      { ...DASHBOARD, requestedBy: null },
    ]) {
      const error = await captureError(() => insertPayment(invalid));
      expect(checkFailed(error, "bill_payments_requester_ck")).toBe(true);
    }
  });

  it.each(["failed", "received"] as const)(
    "clears the original receipt address when %s, without allowing replacement",
    async (state) => {
      const receiptEmail = "guest@example.org";
      const id = await insertPayment({
        source: "customer",
        deviceId: null,
        requestedBy: null,
        receiptEmail,
      });
      const read = () =>
        suite.db
          .select({ email: billPayments.receiptEmail })
          .from(billPayments)
          .where(eq(billPayments.id, id));
      expect(await read()).toEqual([{ email: receiptEmail }]);
      for (const change of ["receipt_email = 'other@example.org'", "receipt_email = null"]) {
        const error = await captureError(() => updatePayment(id, change));
        expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
      }
      await updatePayment(id, `state = '${state}', ${state}_at = '${AT}', receipt_email = null`);
      expect(await read()).toEqual([{ email: null }]);
      const restore = await captureError(() =>
        updatePayment(id, "receipt_email = 'guest@example.org'"),
      );
      expect(triggerRaised(restore, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
    },
  );

  it("refuses a customer receipt address on a staff payment", async () => {
    const error = await captureError(() => insertPayment({ receiptEmail: "guest@example.org" }));
    expect(checkFailed(error, "bill_payments_receipt_email_ck")).toBe(true);
  });

  it("accepts origin dashboard with no device, and refuses it with one", async () => {
    const id = await insertPayment({ source: "dashboard", deviceId: null });
    const [row] = await suite.db
      .select({ source: billPayments.source, deviceId: billPayments.deviceId })
      .from(billPayments)
      .where(eq(billPayments.id, id));
    expect(row).toEqual({ source: "dashboard", deviceId: null });
    const error = await captureError(() => insertPayment({ source: "dashboard" }));
    expect(checkFailed(error, "bill_payments_source_device_ck")).toBe(true);
  });

  it("a bill payment of method booking_advance is stored received with no tendered amount, and refused with one", async () => {
    const received = {
      method: "booking_advance",
      state: "received",
      receivedAt: AT,
      source: "dashboard",
      deviceId: null,
    } as const;
    const id = await insertPayment(received);
    const [row] = await suite.db
      .select({
        method: billPayments.method,
        state: billPayments.state,
        tendered: billPayments.tendered,
      })
      .from(billPayments)
      .where(eq(billPayments.id, id));
    expect(row).toEqual({ method: "booking_advance", state: "received", tendered: null });
    const error = await captureError(() => insertPayment({ ...received, tendered: 1000 }));
    expect(checkFailed(error, "bill_payments_tendered_ck")).toBe(true);
  });

  it("a booking's payment taken outside Waitron is stored received with no tendered amount, and refused with one", async () => {
    const outside = {
      method: "outside_waitron",
      bookingId: "a booking",
      state: "received",
      receivedAt: AT,
    } as const;
    const id = await insertPayment(outside);
    const [row] = await suite.db
      .select({ method: billPayments.method, bookingId: billPayments.bookingId })
      .from(billPayments)
      .where(eq(billPayments.id, id));
    expect(row).toEqual({ method: "outside_waitron", bookingId: "a booking" });
    const error = await captureError(() => insertPayment({ ...outside, tendered: 1000 }));
    expect(checkFailed(error, "bill_payments_tendered_ck")).toBe(true);
  });

  it.each(["requestedBy", "attestedBy"] as const)(
    "requires a person for bill payment %s and restricts deleting them",
    async (column) => {
      const payment =
        column === "attestedBy"
          ? ({ state: "failed", failedAt: AT, attestationNote: "Provider confirmed" } as const)
          : {};
      const error = await captureError(() =>
        insertPayment({ ...payment, [column]: "missing-person" }),
      );
      expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);

      const personId = await seedPerson(suite.db, { displayName: `Payment ${column}` });
      await insertPayment({ ...payment, [column]: personId });
      const deletion = await captureError(() =>
        inTx((tx) => tx.delete(persons).where(eq(persons.id, personId))),
      );
      expect(restrictRefused(deletion)).toBe(true);
    },
  );

  function refundValues(billPaymentId: string, overrides: Partial<RefundValues> = {}) {
    nextSubmission += 1;
    return {
      billPaymentId,
      submissionId: `refund-${nextSubmission}`,
      fingerprint: "fingerprint",
      nodeId,
      method: "card" as const,
      provider: "stripe",
      providerPaymentRef: `charge-${nextSubmission}`,
      appliedAmount: 500,
      tipAmount: 0,
      reason: "wrong item",
      authorizedBy: MANAGER,
      requestedBy: PERSON,
      source: "device" as const,
      deviceId,
      state: "pending" as const,
      ...overrides,
    };
  }

  async function insertRefund(
    billPaymentId: string,
    overrides: Partial<RefundValues> = {},
  ): Promise<string> {
    const [row] = await inTx((tx) =>
      tx
        .insert(refunds)
        .values(refundValues(billPaymentId, overrides))
        .returning({ id: refunds.id }),
    );
    return row!.id;
  }

  function run(statement: ReturnType<typeof sql>): Promise<unknown> {
    return inTx(async (tx) => tx.run(statement));
  }

  function updatePayment(id: string, set: string): Promise<unknown> {
    return run(sql`update bill_payments set ${sql.raw(set)} where id = ${id}`);
  }

  function updateRefund(id: string, set: string): Promise<unknown> {
    return run(sql`update refunds set ${sql.raw(set)} where id = ${id}`);
  }

  async function paymentState(id: string): Promise<string> {
    const [row] = await inTx((tx) =>
      tx.select({ state: billPayments.state }).from(billPayments).where(eq(billPayments.id, id)),
    );
    return row!.state;
  }

  async function receivedPayment(overrides: Partial<PaymentValues> = {}): Promise<string> {
    return insertPayment({ state: "received", receivedAt: AT, ...overrides });
  }

  async function tenderFor(
    billPaymentId: string | null,
    amount = 1000,
    workingOrderId: string | null = null,
    source: "device" | "customer" = "device",
    staffPaymentId?: string,
    tipAmount = 0,
  ): Promise<string> {
    nextInvoice += 1;
    const invoiceNumber = nextInvoice;
    return inTx(async (tx) => {
      const [sale] = await tx
        .insert(sales)
        .values({
          source,
          deviceId: source === "device" ? deviceId : null,
          nodeId,
          seriesId,
          invoiceNumber,
          issuedAt: AT,
          issuedOffsetMinutes: 120,
          total: staffPaymentId ? amount * 2 : amount,
          vatBreakdown: [],
          locale: "es",
          invoiceLocales: ["es"],
          fiscalBackend: "verifactu",
          fiscalState: "recorded",
          workingOrderId,
        })
        .returning({ id: sales.id });
      await tx.insert(tenders).values({
        saleId: sale!.id,
        method: "card",
        amount,
        tipAmount,
        settledAt: AT,
        billPaymentId,
      });
      if (staffPaymentId)
        await tx.insert(tenders).values({
          saleId: sale!.id,
          method: "card",
          amount,
          settledAt: AT,
          billPaymentId: staffPaymentId,
        });
      return sale!.id;
    });
  }

  it.each([null, "phone"])("refuses mixed email before closing (%s)", async (phoneId) => {
    const recipient = "payer@example.org";
    const payment = await receivedPayment({
      phoneId,
      remainingAfter: 500,
      receiptEmail: recipient,
      source: "customer",
      deviceId: null,
      requestedBy: null,
    });
    const saleId = await tenderFor(payment, 1000, null, "customer", await receivedPayment());
    await suite.db.insert(saleSettlements).values({ saleId, settledAt: AT });
    await expect(
      suite.db.insert(invoiceDeliveries).values({
        saleId,
        requestKey: payment,
        generation: 1,
        medium: "email",
        recipient,
        designation: "original",
        status: "queued",
      }),
    ).rejects.toThrow("invoice_deliveries_person_ck");
  });

  it("only the original email of a customer-made, customer-paid sale needs no staff", async () => {
    const db = suite.db;
    const pay = () =>
      receivedPayment({
        receiptEmail: "guest@example.org",
        source: "customer",
        deviceId: null,
        requestedBy: null,
      });
    const saleId = await tenderFor(await pay(), 1000, null, "customer");
    const staffPaid = await tenderFor(await receivedPayment(), 1000, null, "customer");
    const tillSale = await tenderFor(await pay());
    const email = {
      saleId,
      requestKey: "original",
      generation: 1,
      medium: "email",
      recipient: "guest@example.org",
      designation: "original",
      status: "sent",
    } as const;
    const refusal = "invoice_deliveries_person_ck";
    await expect(db.insert(invoiceDeliveries).values(email)).rejects.toThrow(refusal);
    for (const id of [saleId, staffPaid, tillSale]) {
      await db.insert(saleSettlements).values({ saleId: id, settledAt: AT });
    }
    for (const id of [staffPaid, tillSale]) {
      await expect(db.insert(invoiceDeliveries).values({ ...email, saleId: id })).rejects.toThrow(
        refusal,
      );
    }
    await expect(
      db.insert(invoiceDeliveries).values({ ...email, madeByRetry: true }),
    ).rejects.toThrow(refusal);
    await expect(
      db.insert(invoiceDeliveries).values({ ...email, recipient: "other@example.org" }),
    ).rejects.toThrow(refusal);
    const [saved] = await db
      .insert(invoiceDeliveries)
      .values({ ...email, status: "failed" })
      .returning();
    expect(saved).toMatchObject({ saleId, personId: null, recipient: email.recipient });
    const change = (values: Partial<typeof invoiceDeliveries.$inferInsert>) =>
      db.update(invoiceDeliveries).set(values).where(eq(invoiceDeliveries.id, saved!.id));
    const retry = { ...email, requestKey: "retry", generation: 2 };
    const insert = (values: Partial<typeof invoiceDeliveries.$inferInsert>) =>
      db.insert(invoiceDeliveries).values({ ...retry, ...values });
    await expect(insert({ recipient: "other@example.org" })).rejects.toThrow(refusal);
    await expect(insert({ madeByRetry: true })).rejects.toThrow(refusal);
    const [sent] = await insert({}).returning();
    await expect(
      db
        .update(invoiceDeliveries)
        .set({ status: "queued" })
        .where(eq(invoiceDeliveries.id, sent!.id)),
    ).rejects.toThrow(refusal);
    await db
      .insert(invoiceDeliveries)
      .values({ ...email, saleId: tillSale, personId: PERSON, status: "failed" });
    await expect(insert({ saleId: tillSale })).rejects.toThrow(refusal);
    await expect(insert({ generation: 3, requestKey: "again" })).rejects.toThrow(refusal);
    await expect(change({ recipient: "other@example.org" })).rejects.toThrow(refusal);
    await expect(change({ saleId: tillSale })).rejects.toThrow(refusal);
    await expect(change({ status: "queued" })).rejects.toThrow(refusal);
  });

  it("stores a capture's remaining balance only as it becomes received, then freezes it", async () => {
    const id = await insertPayment();
    const [pending] = await inTx((tx) =>
      tx.select().from(billPayments).where(eq(billPayments.id, id)),
    );
    expect(pending).toHaveProperty("remainingAfter", null);
    for (const change of [
      "remaining_after = 2000",
      "state = 'failed', failed_at = '2026-09-27T12:05:00.000Z', remaining_after = 2000",
    ]) {
      expect(
        triggerRaised(
          await captureError(() => updatePayment(id, change)),
          BILL_PAYMENT_CHANGE_REFUSAL,
        ),
      ).toBe(true);
    }
    await updatePayment(
      id,
      "state = 'received', received_at = '2026-09-27T12:00:00.000Z', remaining_after = 2000",
    );
    const [received] = await inTx((tx) =>
      tx.select().from(billPayments).where(eq(billPayments.id, id)),
    );
    expect(received).toHaveProperty("remainingAfter", 2000);
    expect(
      triggerRaised(
        await captureError(() => updatePayment(id, "remaining_after = 1000")),
        BILL_PAYMENT_CHANGE_REFUSAL,
      ),
    ).toBe(true);
    await updatePayment(id, "state = 'declined'");
    const [declined] = await inTx((tx) =>
      tx.select().from(billPayments).where(eq(billPayments.id, id)),
    );
    expect(declined).toHaveProperty("remainingAfter", 2000);
  });

  it("stores the row mark of a card's receipt only as it becomes received, then freezes it", async () => {
    const id = await insertPayment();
    const cash = await receivedPayment({ method: "cash", tendered: 1000 });
    for (const [payment, change] of [
      [id, "received_after_row = 7"],
      [id, "state = 'failed', failed_at = '2026-09-27T12:05:00.000Z', received_after_row = 7"],
      [cash, "received_after_row = 7"],
    ] as const) {
      expect(
        triggerRaised(
          await captureError(() => updatePayment(payment, change)),
          BILL_PAYMENT_CHANGE_REFUSAL,
        ),
      ).toBe(true);
    }
    await updatePayment(
      id,
      "state = 'received', received_at = '2026-09-27T12:00:00.000Z', received_after_row = 7",
    );
    const [received] = await inTx((tx) =>
      tx.select().from(billPayments).where(eq(billPayments.id, id)),
    );
    expect(received).toHaveProperty("receivedAfterRow", 7);
    for (const change of ["received_after_row = 8", "received_after_row = null"]) {
      expect(
        triggerRaised(
          await captureError(() => updatePayment(id, change)),
          BILL_PAYMENT_CHANGE_REFUSAL,
        ),
      ).toBe(true);
    }
    await updatePayment(id, "state = 'declined'");
    const [declined] = await inTx((tx) =>
      tx.select().from(billPayments).where(eq(billPayments.id, id)),
    );
    expect(declined).toHaveProperty("receivedAfterRow", 7);
  });

  describe("bill_payments columns and checks", () => {
    it("refuses to rewrite the expected cash on a settled waiter float", async () => {
      const waiter = await seedPerson(suite.db, { displayName: "Settled waiter" });
      const [drawer] = await suite.db
        .insert(printers)
        .values({
          name: "Settlement drawer",
          transport: "network_tcp",
          host: "settlement.test",
          hasCashDrawer: true,
        })
        .returning();
      const floatId = "cccccccc-0000-4000-8000-000000000006";
      await run(sql`insert into waiter_floats (id, person_id, opened_at, settlement_drawer_id,
        first_count, expected_at_settlement, settled_at) values
        (${floatId}, ${waiter}, ${AT}, ${drawer!.id}, 900, 1000, ${LATER})`);
      const edit = await captureError(() =>
        run(sql`update waiter_floats set expected_at_settlement = 900 where id = ${floatId}`),
      );
      expect(triggerRaised(edit, "waiter float cannot make that change")).toBe(true);
    });

    it("preserves the first cash float count when a recount is saved", async () => {
      const floatId = "cccccccc-0000-4000-8000-000000000005";
      const waiter = await seedPerson(suite.db, { displayName: "Waiter" });
      await run(
        sql`insert into waiter_floats (id, person_id, opened_at) values (${floatId}, ${waiter}, ${AT})`,
      );
      await run(sql`update waiter_floats set first_count = 900 where id = ${floatId}`);
      const edit = await captureError(() =>
        run(sql`update waiter_floats set first_count = 1000 where id = ${floatId}`),
      );
      expect(triggerRaised(edit, "waiter float cannot make that change")).toBe(true);
      await run(sql`update waiter_floats set recount = 1000 where id = ${floatId}`);
      expect(
        suite.db.get(sql`select first_count, recount from waiter_floats where id = ${floatId}`),
      ).toEqual({
        first_count: 900,
        recount: 1000,
      });
      await run(sql`update waiter_floats set recount = 1100 where id = ${floatId}`);
      expect(
        suite.db.get(sql`select first_count, recount from waiter_floats where id = ${floatId}`),
      ).toEqual({ first_count: 900, recount: 1100 });
      const deletion = await captureError(() =>
        run(sql`delete from waiter_floats where id = ${floatId}`),
      );
      expect(triggerRaised(deletion, "a waiter float is never deleted")).toBe(true);
    });

    it("refuses to assign a card payment to a waiter's cash float", async () => {
      const floatId = "cccccccc-0000-4000-8000-000000000003";
      await run(
        sql`insert into waiter_floats (id, person_id, opened_at) values (${floatId}, ${MANAGER}, ${AT})`,
      );
      const error = await captureError(() =>
        run(sql`insert into bill_payments (
          id, working_order_id, submission_id, fingerprint, kind, method, applied, state,
          requested_by, source, device_id, created_at, waiter_float_id
        ) values (
          'card-with-float', ${billId}, 'card-with-float', 'fingerprint', 'contribution', 'card',
          1000, 'pending', ${MANAGER}, 'device', ${deviceId}, ${AT}, ${floatId}
        )`),
      );
      expect(checkFailed(error, "bill_payments_waiter_float_ck")).toBe(true);
    });

    it("keeps a cash payment linked to the float that took it", async () => {
      const floatId = "cccccccc-0000-4000-8000-000000000004";
      await run(
        sql`insert into waiter_floats (id, person_id, opened_at) values (${floatId}, ${PERSON}, ${AT})`,
      );
      await run(sql`insert into bill_payments (
        id, working_order_id, submission_id, fingerprint, kind, method, applied, tendered, state,
        requested_by, source, device_id, created_at, received_at, waiter_float_id
      ) values (
        'cash-with-float', ${billId}, 'cash-with-float', 'fingerprint', 'contribution', 'cash',
        1000, 1000, 'received', ${PERSON}, 'device', ${deviceId}, ${AT}, ${AT}, ${floatId}
      )`);
      const error = await captureError(() =>
        updatePayment("cash-with-float", "waiter_float_id = null"),
      );
      expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
    });

    it("writes and reads back a pending card contribution", async () => {
      const id = await insertPayment();
      const [row] = await inTx((tx) =>
        tx.select().from(billPayments).where(eq(billPayments.id, id)),
      );
      expect(row).toMatchObject({
        workingOrderId: billId,
        kind: "contribution",
        shareOf: null,
        method: "card",
        applied: 1000,
        tip: 0,
        held: 0,
        tendered: null,
        state: "pending",
        requestedBy: PERSON,
        source: "device",
        deviceId,
        receivedAt: null,
        failedAt: null,
      });
      expect(typeof row!.createdAt).toBe("string");
    });

    it("keeps a submission id unique per bill, and lets another bill reuse it", async () => {
      await insertPayment({ submissionId: "same" });
      const error = await captureError(() => insertPayment({ submissionId: "same" }));
      expect(
        refusalOn(error, UNIQUE_VIOLATION, {
          table: "bill_payments",
          columns: ["working_order_id", "submission_id"],
        }),
      ).toBe(true);
      await insertPayment({ submissionId: "same", workingOrderId: otherBillId });
    });

    it("names an existing bill and an existing device", async () => {
      const missing = "dddddddd-0000-4000-8000-0000000000ff";
      expect(
        isRefusal(
          await captureError(() => insertPayment({ workingOrderId: missing })),
          FOREIGN_KEY_VIOLATION,
        ),
      ).toBe(true);
      expect(
        isRefusal(
          await captureError(() => insertPayment({ deviceId: missing })),
          FOREIGN_KEY_VIOLATION,
        ),
      ).toBe(true);
    });

    it.each([
      ["an unknown kind", { kind: "gift" }, "bill_payments_kind_ck"],
      ["the old items kind", { kind: "items" }, "bill_payments_kind_ck"],
      ["an unknown method", { method: "voucher" }, "bill_payments_method_ck"],
      ["an unknown state", { state: "lost" }, "bill_payments_state_ck"],
      ["a share with no count", { kind: "share", shareOf: null }, "bill_payments_share_of_ck"],
      ["a share among no one", { kind: "share", shareOf: 0 }, "bill_payments_share_of_ck"],
      [
        "a count on a contribution",
        { kind: "contribution", shareOf: 2 },
        "bill_payments_share_of_ck",
      ],
      [
        "cash with nothing handed over",
        { method: "cash", tendered: null },
        "bill_payments_tendered_ck",
      ],
      [
        "a card with cash handed over",
        { method: "card", tendered: 1000 },
        "bill_payments_tendered_ck",
      ],
      [
        "cash handed over below the applied amount plus the tip",
        { method: "cash", applied: 1000, tip: 100, tendered: 1099 },
        "bill_payments_tendered_ck",
      ],
      ["nothing paid at all", { applied: 0, tip: 0 }, "bill_payments_amounts_ck"],
      ["a negative tip", { applied: 1000, tip: -1 }, "bill_payments_amounts_ck"],
      ["a negative applied amount", { applied: -1, tip: 500 }, "bill_payments_amounts_ck"],
      [
        "a received payment with no time",
        { state: "received", receivedAt: null },
        "bill_payments_received_at_ck",
      ],
      [
        "a pending payment with a received time",
        { state: "pending", receivedAt: AT },
        "bill_payments_received_at_ck",
      ],
      [
        "a failed payment with no time",
        { state: "failed", failedAt: null },
        "bill_payments_failed_at_ck",
      ],
      [
        "a pending payment with a failed time",
        { state: "pending", failedAt: AT },
        "bill_payments_failed_at_ck",
      ],
      [
        "an attestation with no note",
        { state: "failed", failedAt: AT, attestedBy: MANAGER },
        "bill_payments_attestation_ck",
      ],
      [
        "a note with no attester",
        { state: "failed", failedAt: AT, attestationNote: "SumUp dashboard" },
        "bill_payments_attestation_ck",
      ],
      [
        "an attestation with a blank note",
        { state: "failed", failedAt: AT, attestedBy: MANAGER, attestationNote: "  " },
        "bill_payments_attestation_ck",
      ],
      [
        "an attestation on a pending payment",
        { attestedBy: MANAGER, attestationNote: "SumUp dashboard" },
        "bill_payments_attestation_ck",
      ],
    ] as const)("refuses %s", async (_name, overrides, check) => {
      const error = await captureError(() =>
        insertPayment(overrides as unknown as Partial<PaymentValues>),
      );
      expect(checkFailed(error, check)).toBe(true);
    });

    it.each([
      ["a share among two", { kind: "share", shareOf: 2 }],
      ["cash handed over exactly", { method: "cash", applied: 1000, tip: 100, tendered: 1100 }],
      ["a tip alone, applied nothing", { applied: 0, tip: 100 }],
      ["a received payment with its time", { state: "received", receivedAt: AT }],
      ["a declined payment keeps its received time", { state: "declined", receivedAt: AT }],
      ["a failed payment with its time", { state: "failed", failedAt: AT }],
      [
        "an attested failure",
        { state: "failed", failedAt: AT, attestedBy: MANAGER, attestationNote: "SumUp dashboard" },
      ],
    ] as const)("accepts %s (the control for the checks above)", async (_name, overrides) => {
      await insertPayment(overrides as unknown as Partial<PaymentValues>);
    });
  });

  describe("bill_payments_guard_update: the state moves one way, and a received payment's amounts change only as kept tip", () => {
    it("allows pending to received, stamping the time", async () => {
      const id = await insertPayment();
      await updatePayment(id, `state = 'received', received_at = '${AT}'`);
      expect(await paymentState(id)).toBe("received");
    });

    it("allows pending to failed, stamping the time", async () => {
      const id = await insertPayment();
      await updatePayment(id, `state = 'failed', failed_at = '${AT}'`);
      expect(await paymentState(id)).toBe("failed");
    });

    it("allows received to declined while no tender names the payment", async () => {
      const id = await receivedPayment();
      await updatePayment(id, `state = 'declined'`);
      expect(await paymentState(id)).toBe("declined");
    });

    it("refuses received to declined once a tender names the payment", async () => {
      const id = await receivedPayment();
      await tenderFor(id);
      const error = await captureError(() => updatePayment(id, `state = 'declined'`));
      expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
      expect(await paymentState(id)).toBe("received");
    });

    it("refuses a change to whether the payer wants their own receipt once received", async () => {
      const id = await receivedPayment({ ownReceipt: true, invoiceType: "F2" });
      const error = await captureError(() => updatePayment(id, `own_receipt = 0`));
      expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
      const [row] = await inTx((tx) =>
        tx
          .select({ ownReceipt: billPayments.ownReceipt })
          .from(billPayments)
          .where(eq(billPayments.id, id)),
      );
      expect(row).toEqual({ ownReceipt: true });
    });

    it("allows an update that changes nothing", async () => {
      const id = await receivedPayment();
      await updatePayment(id, `state = state`);
      expect(await paymentState(id)).toBe("received");
    });

    it.each([
      [
        "received back to pending",
        { state: "received", receivedAt: AT },
        `state = 'pending', received_at = null`,
      ],
      [
        "received to failed",
        { state: "received", receivedAt: AT },
        `state = 'failed', received_at = null, failed_at = '${AT}'`,
      ],
      [
        "failed to received",
        { state: "failed", failedAt: AT },
        `state = 'received', failed_at = null, received_at = '${AT}'`,
      ],
      [
        "failed back to pending",
        { state: "failed", failedAt: AT },
        `state = 'pending', failed_at = null`,
      ],
      ["declined back to received", { state: "declined", receivedAt: AT }, `state = 'received'`],
      ["pending straight to declined", {}, `state = 'declined', received_at = '${AT}'`],
      ["a received time moved", { state: "received", receivedAt: AT }, `received_at = '${LATER}'`],
      [
        "a received time moved while declining",
        { state: "received", receivedAt: AT },
        `state = 'declined', received_at = '${LATER}'`,
      ],
      ["a failed time moved", { state: "failed", failedAt: AT }, `failed_at = '${LATER}'`],
    ] as const)("refuses %s", async (_name, start, set) => {
      const id = await insertPayment(start as Partial<PaymentValues>);
      const error = await captureError(() => updatePayment(id, set));
      expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
    });

    it("records the actual amounts as a pending card payment becomes received", async () => {
      const id = await insertPayment();
      await updatePayment(id, `applied = 900, tip = 25, state = 'received', received_at = '${AT}'`);
      const [row] = await inTx((tx) =>
        tx
          .select({
            state: billPayments.state,
            applied: billPayments.applied,
            tip: billPayments.tip,
          })
          .from(billPayments)
          .where(eq(billPayments.id, id)),
      );
      expect(row).toEqual({ state: "received", applied: 900, tip: 25 });
    });

    describe.each(["applied", "tip"] as const)(
      "%s does not change alone outside card confirmation",
      (column) => {
        it.each([
          ["a pending card payment", {}, "state = 'pending'"],
          ["a card failure", {}, `state = 'failed', failed_at = '${AT}'`],
          ["a received payment", { state: "received", receivedAt: AT }, "state = 'received'"],
          [
            "a received payment being declined",
            { state: "received", receivedAt: AT },
            "state = 'declined'",
          ],
          ["a failed payment", { state: "failed", failedAt: AT }, "state = 'failed'"],
          ["a declined payment", { state: "declined", receivedAt: AT }, "state = 'declined'"],
          [
            "a cash payment being received",
            { method: "cash", tendered: 5000 },
            `state = 'received', received_at = '${AT}'`,
          ],
        ] as const)("refuses an amount change on %s", async (_name, start, transition) => {
          const id = await insertPayment(start as Partial<PaymentValues>);
          const error = await captureError(() =>
            updatePayment(id, `${column} = 999, ${transition}`),
          );
          expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
          const [row] = await inTx((tx) =>
            tx
              .select({
                state: billPayments.state,
                applied: billPayments.applied,
                tip: billPayments.tip,
              })
              .from(billPayments)
              .where(eq(billPayments.id, id)),
          );
          expect(row).toEqual({
            state: "state" in start ? start.state : "pending",
            applied: 1000,
            tip: 0,
          });
        });
      },
    );

    it.each([
      ["the cash handed over", `tendered = 5000`],
      ["the kind", `kind = 'share'`],
      ["the share count", `kind = 'share', share_of = 2`],
      ["the method", `method = 'cash', tendered = 2000`],
      ["the booking it was for", `booking_id = 'another'`],
      ["the bill", `working_order_id = '${"__OTHER__"}'`],
      ["the submission id", `submission_id = 'moved'`],
      ["the paying phone", "phone_id = 'another'"],
      ["the fingerprint", `fingerprint = 'other'`],
      ["who took it", `requested_by = '${MANAGER}'`],
      ["the device", `device_id = '__DEVICE2__'`],
      ["the source", `source = 'demo_seed', device_id = null`],
      ["when it was made", `created_at = '${LATER}'`],
      ["whether the payer wants their own receipt", `own_receipt = 1`],
      ["the invoice customer's tax number", `recipient_tax_id = 'B12345678'`],
      ["the invoice customer's legal name", `recipient_legal_name = 'Acme SL'`],
      ["the invoice customer's address", `recipient_address = 'Calle Mayor 1'`],
      ["the invoice customer's country", `recipient_country_code = 'ES'`],
      ["the invoice customer's identifier type", `recipient_identifier_type = 'passport'`],
      ["the invoice customer's identifier country", `recipient_identifier_country_code = 'FR'`],
      ["how the payer's invoice is sent", `invoice_delivery = '{"medium":"receipt"}'`],
      ["the payer's invoice type", `invoice_type = 'F2'`],
    ])("refuses a change to %s, even alongside a legal transition", async (_name, set) => {
      const id = await insertPayment();
      const statement = set.replace("__OTHER__", otherBillId).replace("__DEVICE2__", device2);
      const error = await captureError(() =>
        updatePayment(id, `${statement}, state = 'received', received_at = '${AT}'`),
      );
      expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
      expect(await paymentState(id)).toBe("pending");
    });

    it("refuses a delete", async () => {
      const id = await insertPayment();
      const error = await captureError(() => run(sql`delete from bill_payments where id = ${id}`));
      expect(triggerRaised(error, BILL_PAYMENT_DELETE_REFUSAL)).toBe(true);
    });
  });

  describe("bill_payments_invoice_choice_insert: a payer's own invoice choice", () => {
    const CUSTOMER = {
      recipientTaxId: "B12345678",
      recipientLegalName: "Acme SL",
      recipientAddress: "Calle Mayor 1, 28013 Madrid",
      recipientCountryCode: "ES",
    } as const;

    async function choiceOf(id: string) {
      const [row] = await inTx((tx) =>
        tx
          .select({
            ownReceipt: billPayments.ownReceipt,
            invoiceType: billPayments.invoiceType,
            recipientTaxId: billPayments.recipientTaxId,
            recipientLegalName: billPayments.recipientLegalName,
            recipientAddress: billPayments.recipientAddress,
            recipientCountryCode: billPayments.recipientCountryCode,
            recipientIdentifierType: billPayments.recipientIdentifierType,
            recipientIdentifierCountryCode: billPayments.recipientIdentifierCountryCode,
            invoiceDelivery: billPayments.invoiceDelivery,
          })
          .from(billPayments)
          .where(eq(billPayments.id, id)),
      );
      return row;
    }

    it("stores a full customer, with an identifier, on a payment with its own receipt", async () => {
      const delivery = { medium: "email", recipient: "ana@example.com", personId: PERSON } as const;
      const id = await insertPayment({
        ownReceipt: true,
        invoiceType: "F1",
        ...CUSTOMER,
        recipientIdentifierType: "passport",
        recipientIdentifierCountryCode: "FR",
        invoiceDelivery: delivery,
      });
      expect(await choiceOf(id)).toEqual({
        ownReceipt: true,
        invoiceType: "F1",
        ...CUSTOMER,
        recipientIdentifierType: "passport",
        recipientIdentifierCountryCode: "FR",
        invoiceDelivery: delivery,
      });
    });

    it("stores a delivery with no customer on a payment with its own receipt", async () => {
      const id = await insertPayment({
        ownReceipt: true,
        invoiceType: "F2",
        invoiceDelivery: { medium: "receipt" },
      });
      expect(await choiceOf(id)).toMatchObject({
        ownReceipt: true,
        invoiceType: "F2",
        recipientTaxId: null,
        invoiceDelivery: { medium: "receipt" },
      });
    });

    it("stores a receipt delivery naming the device that chose it, with no customer", async () => {
      const delivery = { medium: "receipt", deviceId: "dev-1" } as const;
      const id = await insertPayment({
        ownReceipt: true,
        invoiceType: "F2",
        invoiceDelivery: delivery,
      });
      expect(await choiceOf(id)).toMatchObject({ recipientTaxId: null, invoiceDelivery: delivery });
    });

    it.each([
      ["an email delivery", { medium: "email", recipient: "ana@example.com", personId: PERSON }],
      ["an A4 delivery", { medium: "a4", pagePrinterId: "printer-a4", personId: PERSON }],
      ["a receipt delivery naming a printer", { medium: "receipt", printerId: "printer-1" }],
    ] as const)("refuses %s with no customer", async (_name, delivery) => {
      const error = await captureError(() =>
        insertPayment({ ownReceipt: true, invoiceType: "F2", invoiceDelivery: delivery }),
      );
      expect(triggerRaised(error, BILL_PAYMENT_INVOICE_DELIVERY_REFUSAL)).toBe(true);
    });

    it.each([
      ["a customer with no legal name", { ...CUSTOMER, recipientLegalName: null }],
      ["a customer with no address", { ...CUSTOMER, recipientAddress: null }],
      ["a customer with no country", { ...CUSTOMER, recipientCountryCode: null }],
      ["a legal name with no tax number", { ...CUSTOMER, recipientTaxId: null }],
      [
        "an identifier type without its country",
        { ...CUSTOMER, recipientIdentifierType: "passport" },
      ],
      [
        "an identifier country without its type",
        { ...CUSTOMER, recipientIdentifierCountryCode: "FR" },
      ],
      [
        "an identifier type outside the list",
        {
          ...CUSTOMER,
          recipientIdentifierType: "library-card",
          recipientIdentifierCountryCode: "FR",
        },
      ],
      [
        "a lowercase identifier country",
        { ...CUSTOMER, recipientIdentifierType: "passport", recipientIdentifierCountryCode: "es" },
      ],
      ["a tax number of only spaces", { ...CUSTOMER, recipientTaxId: "   " }],
    ] as const)("refuses %s", async (_name, customer) => {
      const error = await captureError(() =>
        insertPayment({
          ownReceipt: true,
          invoiceType: "F1",
          ...(customer as Partial<PaymentValues>),
        }),
      );
      expect(triggerRaised(error, BILL_PAYMENT_INVOICE_CUSTOMER_REFUSAL)).toBe(true);
    });

    it.each([
      ["a customer", CUSTOMER],
      ["a delivery", { invoiceDelivery: { medium: "receipt" } }],
      ["a full invoice type", { invoiceType: "F1" }],
      ["a ticket invoice type", { invoiceType: "F2" }],
    ] as const)("refuses %s on a payment without its own receipt", async (_name, choice) => {
      const error = await captureError(() =>
        insertPayment({ ownReceipt: false, ...(choice as Partial<PaymentValues>) }),
      );
      expect(triggerRaised(error, BILL_PAYMENT_INVOICE_OWN_RECEIPT_REFUSAL)).toBe(true);
    });

    it("stores a ticket type with no customer on a payment with its own receipt", async () => {
      const id = await insertPayment({ ownReceipt: true, invoiceType: "F2" });
      expect(await choiceOf(id)).toMatchObject({
        ownReceipt: true,
        invoiceType: "F2",
        recipientTaxId: null,
        invoiceDelivery: null,
      });
    });

    it.each([
      ["no invoice type", {}],
      ["a full invoice type with no customer", { invoiceType: "F1" }],
      ["a ticket invoice type with a customer", { invoiceType: "F2", ...CUSTOMER }],
      ["an invoice type outside F1 and F2", { invoiceType: "F3" }],
    ] as const)("refuses an own receipt with %s", async (_name, choice) => {
      const error = await captureError(() =>
        insertPayment({ ownReceipt: true, ...(choice as Partial<PaymentValues>) }),
      );
      expect(triggerRaised(error, BILL_PAYMENT_INVOICE_TYPE_REFUSAL)).toBe(true);
    });
  });

  describe("bill_payments_guard_update: a received payment's excess kept as a tip", () => {
    async function amounts(id: string) {
      const [row] = await inTx((tx) =>
        tx
          .select({ applied: billPayments.applied, tip: billPayments.tip })
          .from(billPayments)
          .where(eq(billPayments.id, id)),
      );
      return row;
    }

    it("a Keep share must be positive", async () => {
      const payment = await receivedPayment();
      const error = await captureError(() =>
        inTx(async (tx) => {
          await tx.execute(sql`insert into bill_kept_tips (id,bill_payment_id,amount,kept_by,kept_at)
          values (${payment},${payment},0,${PERSON},${AT})`);
        }),
      );
      expect(checkFailed(error, "bill_kept_tips_amount_ck")).toBe(true);
    });

    it("a received payment on an open bill may move money from applied to tip", async () => {
      const id = await receivedPayment({ applied: 1500, tip: 0 });
      await updatePayment(id, `applied = 1000, tip = 500`);
      expect(await amounts(id)).toEqual({ applied: 1000, tip: 500 });
    });

    it("a received payment on a placed bill may move it too", async () => {
      const placed = await seedWorkingOrder(suite.db, {
        ...DASHBOARD,
        nodeId,
        status: "open",
        openedAt: AT,
      });
      const id = await receivedPayment({ workingOrderId: placed.id, applied: 1500, tip: 0 });
      await run(sql`update working_orders set status = 'placed' where id = ${placed.id}`);
      await updatePayment(id, `applied = 1000, tip = 500`);
      expect(await amounts(id)).toEqual({ applied: 1000, tip: 500 });
    });

    it("moves only the unrefunded hold to tip after settlement, leaving the meal alone", async () => {
      const bill = await seedWorkingOrder(suite.db, {
        ...DASHBOARD,
        nodeId,
        status: "open",
        openedAt: AT,
      });
      const id = await receivedPayment({ applied: 1500, workingOrderId: bill.id });
      await updatePayment(id, "applied = 1000, held = 500");
      await tenderFor(id, 1000, bill.id);
      await run(sql`update working_orders set status = 'placed' where id = ${bill.id}`);
      await run(
        sql`update working_orders set status = 'settled', settled_at = ${AT} where id = ${bill.id}`,
      );
      await insertRefund(id, { appliedAmount: 200, state: "completed", completedAt: AT });
      for (const change of ["held = 199, tip = 301", "applied = 999, held = 200, tip = 301"]) {
        const error = await captureError(() => updatePayment(id, change));
        expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
      }
      await updatePayment(id, "held = 200, tip = 300");
      expect(await amounts(id)).toEqual({ applied: 1000, tip: 300 });
    });

    it("moves only unrefunded meal money to tip after this settled bill closes again", async () => {
      const settled = () =>
        seedWorkingOrder(suite.db, {
          ...DASHBOARD,
          nodeId,
          status: "settled",
          openedAt: AT,
          settledAt: AT,
        });
      const { id: workingOrderId } = await settled();
      const id = await receivedPayment({ workingOrderId, held: 900 });
      const saleId = await tenderFor(id, 1000, workingOrderId);
      const [tender] = await suite.db.select().from(tenders).where(eq(tenders.saleId, saleId));
      await insertRefund(id, { appliedAmount: 900, state: "completed", completedAt: AT });
      await insertRefund(id, { billPaymentId: null, saleId, tenderId: tender!.id });
      const move = "applied = 500, tip = 500";
      async function refuse(payment: string, change = move) {
        const error = await captureError(() => updatePayment(payment, change));
        expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
      }
      await refuse(id);
      await suite.db.insert(billReopenings).values({
        workingOrderId,
        reopenedAt: LATER,
        reopenedBy: PERSON,
        statusBefore: "settled",
        settledAtBefore: AT,
        reopenedVersionId: saleId,
      });
      await refuse(id);
      await inTx((tx) =>
        tx
          .update(billReopenings)
          .set({ closedAt: LATER, closedBy: PERSON, closedHow: "unchanged" })
          .where(eq(billReopenings.workingOrderId, workingOrderId)),
      );
      await refuse(await receivedPayment({ workingOrderId: (await settled()).id }));
      const advance = await receivedPayment({ workingOrderId });
      await tenderFor(advance);
      await refuse(advance);
      await refuse(await receivedPayment({ workingOrderId, method: "booking_advance" }));
      const ordinary = await receivedPayment({ workingOrderId });
      await refuse(ordinary, "applied = 900, held = 100");
      await refuse(id, "applied = 499, tip = 501");
      await updatePayment(id, move);
      expect(await amounts(id)).toEqual({ applied: 500, tip: 500 });
    });

    it("holds the unrefunded part without creating or losing money", async () => {
      const id = await receivedPayment({ applied: 1500 });
      await insertRefund(id, { appliedAmount: 500, state: "completed", completedAt: AT });
      await updatePayment(id, "applied = 500, held = 1000");
      for (const change of ["held = 1001", "held = 999", "applied = 499, held = 1001"]) {
        const error = await captureError(() => updatePayment(id, change));
        expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
      }
      expect(await amounts(id)).toEqual({ applied: 500, tip: 0 });
    });

    it.each([
      [
        "the move keeps the payment's total",
        { applied: 1500, tip: 0 },
        `applied = 1000, tip = 400`,
      ],
      [
        "a tip may not move back to applied",
        { applied: 1000, tip: 500 },
        `applied = 1500, tip = 0`,
      ],
      [
        "a payment being declined may not move it",
        { applied: 1500, tip: 0 },
        `applied = 1000, tip = 500, state = 'declined'`,
      ],
    ] as const)("%s", async (_name, start, set) => {
      const id = await receivedPayment(start);
      const before = await amounts(id);
      const error = await captureError(() => updatePayment(id, set));
      expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
      expect(await amounts(id)).toEqual(before);
    });

    it.each([
      ["pending", {}],
      ["completed", { state: "completed", completedAt: AT }],
    ] as const)(
      "a move may not leave applied below what the payment's %s refunds take",
      async (_state, refund) => {
        const id = await receivedPayment({ applied: 1500, tip: 0 });
        await insertRefund(id, { appliedAmount: 1200, ...refund });
        const error = await captureError(() => updatePayment(id, `applied = 1000, tip = 500`));
        expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
        expect(await amounts(id)).toEqual({ applied: 1500, tip: 0 });
      },
    );

    it("a move may leave applied at exactly what the payment's refunds take, failed ones aside", async () => {
      const id = await receivedPayment({ applied: 1500, tip: 0 });
      await insertRefund(id, { appliedAmount: 1000, state: "completed", completedAt: AT });
      await insertRefund(id, { appliedAmount: 500, state: "failed", failedAt: AT });
      await updatePayment(id, `applied = 1000, tip = 500`);
      expect(await amounts(id)).toEqual({ applied: 1000, tip: 500 });
    });

    it.each([
      ["pending", {}],
      ["completed", { state: "completed", completedAt: AT }],
    ] as const)(
      "keeps only money left after a %s refund through the bill's own tender",
      async (_, refund) => {
        const bill = await seedWorkingOrder(suite.db, {
          ...DASHBOARD,
          nodeId,
          status: "open",
          openedAt: AT,
        });
        const id = await receivedPayment({ applied: 1500, workingOrderId: bill.id });
        const saleId = await tenderFor(id, 1500, bill.id);
        const [tender] = await suite.db.select().from(tenders).where(eq(tenders.saleId, saleId));
        await insertRefund(id, { billPaymentId: null, saleId, tenderId: tender!.id, ...refund });
        const error = await captureError(() => updatePayment(id, `applied = 499, tip = 1001`));
        expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
        await updatePayment(id, `applied = 500, tip = 1000`);
        expect(await amounts(id)).toEqual({ applied: 500, tip: 1000 });
        expect(await suite.db.select().from(tenders).where(eq(tenders.saleId, saleId))).toEqual([
          tender,
        ]);
      },
    );

    it("a payment on a sale without a bill may not move it", async () => {
      const id = await receivedPayment({ applied: 1500, tip: 0 });
      await tenderFor(id, 1500);
      const error = await captureError(() => updatePayment(id, `applied = 1000, tip = 500`));
      expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
      expect(await amounts(id)).toEqual({ applied: 1500, tip: 0 });
    });

    it("a pending payment may not move it", async () => {
      const id = await insertPayment({ method: "cash", tendered: 2000, applied: 1500, tip: 0 });
      const error = await captureError(() => updatePayment(id, `applied = 1000, tip = 500`));
      expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
      expect(await amounts(id)).toEqual({ applied: 1500, tip: 0 });
    });

    it("a payment on an abandoned bill may not move it", async () => {
      const abandoned = await seedWorkingOrder(suite.db, {
        ...DASHBOARD,
        nodeId,
        status: "open",
        openedAt: AT,
      });
      const id = await receivedPayment({ workingOrderId: abandoned.id, applied: 1500, tip: 0 });
      await run(sql`update working_orders set status = 'abandoned' where id = ${abandoned.id}`);
      const error = await captureError(() => updatePayment(id, `applied = 1000, tip = 500`));
      expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
      expect(await amounts(id)).toEqual({ applied: 1500, tip: 0 });
    });
  });

  describe("bill_payments: a manager's attestation of a pending payment's outcome", () => {
    async function attestation(id: string) {
      const [row] = await inTx((tx) =>
        tx
          .select({
            state: billPayments.state,
            attestedBy: billPayments.attestedBy,
            attestationNote: billPayments.attestationNote,
          })
          .from(billPayments)
          .where(eq(billPayments.id, id)),
      );
      return row!;
    }

    it.each([
      ["received", `received_at = '${AT}'`],
      ["failed", `failed_at = '${AT}'`],
    ] as const)(
      "keeps who attested and their note with the move from pending to %s",
      async (state, stamp) => {
        const id = await insertPayment();
        await updatePayment(
          id,
          `state = '${state}', ${stamp}, attested_by = '${MANAGER}', attestation_note = 'SumUp dashboard shows it'`,
        );
        expect(await attestation(id)).toEqual({
          state,
          attestedBy: MANAGER,
          attestationNote: "SumUp dashboard shows it",
        });
      },
    );

    it.each([
      ["with no outcome", {}, `attested_by = '${MANAGER}', attestation_note = 'n'`],
      [
        "after the outcome",
        { state: "received", receivedAt: AT },
        `attested_by = '${MANAGER}', attestation_note = 'n'`,
      ],
      [
        "while declining a received payment",
        { state: "received", receivedAt: AT },
        `state = 'declined', attested_by = '${MANAGER}', attestation_note = 'n'`,
      ],
    ] as const)("refuses an attestation %s", async (_name, start, set) => {
      const id = await insertPayment(start as Partial<PaymentValues>);
      const error = await captureError(() => updatePayment(id, set));
      expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
    });

    // The guard lets the move out of `pending` through; the table's check refuses the shape.
    it.each([
      ["with only the person", `attested_by = '${MANAGER}'`],
      ["with only the note", `attestation_note = 'n'`],
      ["with an empty note", `attested_by = '${MANAGER}', attestation_note = '  '`],
    ] as const)("refuses an attestation %s", async (_name, set) => {
      const id = await insertPayment();
      const error = await captureError(() =>
        updatePayment(id, `state = 'failed', failed_at = '${AT}', ${set}`),
      );
      expect(checkFailed(error, "bill_payments_attestation_ck")).toBe(true);
      expect(await paymentState(id)).toBe("pending");
    });

    it("refuses a change to an attestation once recorded", async () => {
      const id = await insertPayment();
      await updatePayment(
        id,
        `state = 'failed', failed_at = '${AT}', attested_by = '${MANAGER}', attestation_note = 'first'`,
      );
      const error = await captureError(() => updatePayment(id, `attestation_note = 'second'`));
      expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
      expect((await attestation(id)).attestationNote).toBe("first");
    });
  });

  describe("refunds columns and checks", () => {
    it("writes and reads back a pending card refund", async () => {
      const paymentId = await receivedPayment();
      const id = await insertRefund(paymentId);
      const [row] = await inTx((tx) => tx.select().from(refunds).where(eq(refunds.id, id)));
      expect(row).toMatchObject({
        billPaymentId: paymentId,
        appliedAmount: 500,
        tipAmount: 0,
        reason: "wrong item",
        authorizedBy: MANAGER,
        requestedBy: PERSON,
        source: "device",
        deviceId,
        state: "pending",
        sentAt: null,
        sendCount: 0,
        providerRefundRef: null,
        attestedBy: null,
        attestationNote: null,
        completedAt: null,
        failedAt: null,
      });
    });

    it("keeps a submission id unique per payment, and lets another payment reuse it", async () => {
      const paymentId = await receivedPayment();
      await insertRefund(paymentId, { submissionId: "again" });
      const error = await captureError(() => insertRefund(paymentId, { submissionId: "again" }));
      expect(
        refusalOn(error, UNIQUE_VIOLATION, {
          table: "refunds",
          columns: ["bill_payment_id", "submission_id"],
        }),
      ).toBe(true);
      await insertRefund(await receivedPayment(), { submissionId: "again" });
    });

    it.each([
      ["nothing given back", { appliedAmount: 0, tipAmount: 0 }, "refunds_amounts_ck"],
      ["a negative tip", { appliedAmount: 500, tipAmount: -1 }, "refunds_amounts_ck"],
      ["a negative applied amount", { appliedAmount: -1, tipAmount: 500 }, "refunds_amounts_ck"],
      ["an unknown state", { state: "lost" }, "refunds_state_ck"],
      ["a send counted with no send time", { sendCount: 1, sentAt: null }, "refunds_sent_ck"],
      ["a send time with no send counted", { sendCount: 0, sentAt: AT }, "refunds_sent_ck"],
      [
        "a completed refund with no time",
        { state: "completed", completedAt: null },
        "refunds_completed_at_ck",
      ],
      ["a pending refund with a completed time", { completedAt: AT }, "refunds_completed_at_ck"],
      ["a failed refund with no time", { state: "failed", failedAt: null }, "refunds_failed_at_ck"],
      ["a pending refund with a failed time", { failedAt: AT }, "refunds_failed_at_ck"],
      [
        "an attestation with no note",
        { state: "failed", failedAt: AT, attestedBy: MANAGER },
        "refunds_attestation_ck",
      ],
      [
        "a note with no attester",
        { state: "failed", failedAt: AT, attestationNote: "SumUp support" },
        "refunds_attestation_ck",
      ],
      [
        "an attestation with a blank note",
        { state: "failed", failedAt: AT, attestedBy: MANAGER, attestationNote: "  " },
        "refunds_attestation_ck",
      ],
      [
        "an attestation on a pending refund",
        { attestedBy: MANAGER, attestationNote: "SumUp support" },
        "refunds_attestation_ck",
      ],
    ] as const)("refuses %s", async (_name, overrides, check) => {
      const paymentId = await receivedPayment();
      const error = await captureError(() =>
        insertRefund(paymentId, overrides as unknown as Partial<RefundValues>),
      );
      expect(checkFailed(error, check)).toBe(true);
    });

    it.each([
      ["a tip alone given back", { appliedAmount: 0, tipAmount: 100 }],
      ["a cash refund, completed at once", { state: "completed", completedAt: AT }],
      [
        "an attested failure",
        { state: "failed", failedAt: AT, attestedBy: MANAGER, attestationNote: "SumUp support" },
      ],
      ["a sent refund", { sendCount: 1, sentAt: AT }],
    ] as const)("accepts %s (the control for the checks above)", async (_name, overrides) => {
      await insertRefund(await receivedPayment(), overrides as unknown as Partial<RefundValues>);
    });
  });

  describe("refunds_guard_update: outcome once, sent once, counted up by one", () => {
    async function refundState(id: string) {
      const [row] = await inTx((tx) => tx.select().from(refunds).where(eq(refunds.id, id)));
      return row!;
    }

    it("allows the first send's stamp, a second send's count, then completion with the provider's id", async () => {
      const id = await insertRefund(await receivedPayment());
      await updateRefund(id, `sent_at = '${AT}', send_count = 1`);
      await updateRefund(id, `send_count = 2`);
      await updateRefund(
        id,
        `state = 'completed', completed_at = '${LATER}', provider_refund_ref = 're_123'`,
      );
      expect(await refundState(id)).toMatchObject({
        state: "completed",
        sentAt: AT,
        sendCount: 2,
        providerRefundRef: "re_123",
        completedAt: LATER,
      });
    });

    it("allows the refunds read before the send to arrive with the first send's stamp", async () => {
      const id = await insertRefund(await receivedPayment());
      await updateRefund(id, `sent_at = '${AT}', send_count = 1, refs_before_send = '["101"]'`);
      expect((await refundState(id)).refsBeforeSend).toEqual(["101"]);
    });

    it("allows the provider's id to arrive while the refund is still pending", async () => {
      const id = await insertRefund(await receivedPayment());
      await updateRefund(id, `sent_at = '${AT}', send_count = 1, provider_refund_ref = 're_1'`);
      expect((await refundState(id)).providerRefundRef).toBe("re_1");
    });

    it("allows pending to failed with a manager's attestation", async () => {
      const id = await insertRefund(await receivedPayment());
      await updateRefund(id, `sent_at = '${AT}', send_count = 1`);
      await updateRefund(
        id,
        `state = 'failed', failed_at = '${LATER}', attested_by = '${MANAGER}', attestation_note = 'Refused in the SumUp dashboard'`,
      );
      expect(await refundState(id)).toMatchObject({ state: "failed", attestedBy: MANAGER });
    });

    it("allows an unsent refund to fail: it never left us", async () => {
      const id = await insertRefund(await receivedPayment());
      await updateRefund(id, `state = 'failed', failed_at = '${AT}'`);
      expect((await refundState(id)).state).toBe("failed");
    });

    it("allows an update that changes nothing, even on a completed refund", async () => {
      const id = await insertRefund(await receivedPayment(), {
        state: "completed",
        completedAt: AT,
      });
      await updateRefund(id, `state = state`);
      expect((await refundState(id)).state).toBe("completed");
    });

    it.each([
      [
        "a send time moved once set",
        { sendCount: 1, sentAt: AT },
        `sent_at = '${LATER}', send_count = 2`,
      ],
      ["a send counted twice at once", { sendCount: 1, sentAt: AT }, `send_count = 3`],
      ["a send count lowered", { sendCount: 2, sentAt: AT }, `send_count = 1`],
      [
        "a provider id replaced",
        { sendCount: 1, sentAt: AT, providerRefundRef: "re_1" },
        `provider_refund_ref = 're_2'`,
      ],
      [
        "completed to failed",
        { state: "completed", completedAt: AT },
        `state = 'failed', completed_at = null, failed_at = '${AT}'`,
      ],
      [
        "failed to completed",
        { state: "failed", failedAt: AT },
        `state = 'completed', failed_at = null, completed_at = '${AT}'`,
      ],
      [
        "completed back to pending",
        { state: "completed", completedAt: AT },
        `state = 'pending', completed_at = null`,
      ],
      [
        "a provider id added after completion",
        { state: "completed", completedAt: AT },
        `provider_refund_ref = 're_late'`,
      ],
      [
        "an attestation added after the outcome",
        { state: "failed", failedAt: AT },
        `attested_by = '${MANAGER}', attestation_note = 'late'`,
      ],
      [
        "a send counted after the outcome",
        { state: "failed", failedAt: AT },
        `sent_at = '${AT}', send_count = 1`,
      ],
      [
        "the refunds read before the send, set on a resend",
        { sendCount: 1, sentAt: AT },
        `send_count = 2, refs_before_send = '["101"]'`,
      ],
      [
        "the refunds read before the send, replaced",
        { sendCount: 1, sentAt: AT, refsBeforeSend: ["101"] },
        `refs_before_send = '["101","102"]'`,
      ],
      [
        "the refunds read before the send, set after the outcome",
        { state: "failed", failedAt: AT },
        `refs_before_send = '[]'`,
      ],
    ] as const)("refuses %s", async (_name, start, set) => {
      const id = await insertRefund(await receivedPayment(), start as Partial<RefundValues>);
      const error = await captureError(() => updateRefund(id, set));
      expect(triggerRaised(error, REFUND_CHANGE_REFUSAL)).toBe(true);
    });

    it.each([
      ["the applied amount", `applied_amount = 400`],
      ["the tip given back", `tip_amount = 1`],
      ["the payment", `bill_payment_id = '__OTHER__'`],
      ["the device", `device_id = '__DEVICE2__'`],
      ["the source", `source = 'demo_seed', device_id = null`],
      ["the submission id", `submission_id = 'moved'`],
      ["the fingerprint", `fingerprint = 'other'`],
      ["the reason", `reason = 'other'`],
      ["who authorized it", `authorized_by = '${PERSON}'`],
      ["who asked for it", `requested_by = '${MANAGER}'`],
      ["when it was made", `created_at = '${LATER}'`],
    ])("refuses a change to %s, even alongside a legal send", async (_name, set) => {
      const id = await insertRefund(await receivedPayment());
      const other = await receivedPayment();
      const error = await captureError(() =>
        updateRefund(
          id,
          `${set.replace("__OTHER__", other).replace("__DEVICE2__", device2)}, sent_at = '${AT}', send_count = 1`,
        ),
      );
      expect(triggerRaised(error, REFUND_CHANGE_REFUSAL)).toBe(true);
      expect((await refundState(id)).sendCount).toBe(0);
    });

    it("refuses a delete", async () => {
      const id = await insertRefund(await receivedPayment());
      const error = await captureError(() => run(sql`delete from refunds where id = ${id}`));
      expect(triggerRaised(error, REFUND_DELETE_REFUSAL)).toBe(true);
    });
  });

  describe("tenders.bill_payment_id: a bill payment becomes at most one tender", () => {
    it("refuses a second tender naming the same bill payment", async () => {
      const id = await receivedPayment();
      await tenderFor(id);
      const error = await captureError(() => tenderFor(id));
      expect(
        refusalOn(error, UNIQUE_VIOLATION, { table: "tenders", columns: ["bill_payment_id"] }),
      ).toBe(true);
    });

    it("lets any number of tenders name no bill payment", async () => {
      await tenderFor(null);
      await tenderFor(null);
    });

    it("names an existing bill payment", async () => {
      const error = await captureError(() => tenderFor("dddddddd-0000-4000-8000-0000000000fd"));
      expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
    });
  });

  describe("drawer_opens: a cash payment or refund before the invoice names its bill payment", () => {
    function open(values: Partial<typeof drawerOpens.$inferInsert>): Promise<unknown> {
      return inTx((tx) =>
        tx.insert(drawerOpens).values({ deviceId, personId: PERSON, reason: "manual", ...values }),
      );
    }

    it.each(["bill_payment", "bill_refund"] as const)(
      "accepts a %s open naming the device and the bill payment",
      async (reason) => {
        const billPaymentId = await receivedPayment({ method: "cash", tendered: 1000 });
        await open({ reason, billPaymentId });
      },
    );

    it.each([
      ["a bill payment open with no bill payment", { reason: "bill_payment" }],
      [
        "a bill refund open with no device",
        { reason: "bill_refund", deviceId: null, withPayment: true },
      ],
      ["a cash sale open naming a bill payment", { reason: "cash_sale", withPayment: true }],
      ["a manual open naming a bill payment", { reason: "manual", withPayment: true }],
    ] as const)("refuses %s", async (_name, shape) => {
      const { withPayment, ...values } = { withPayment: false, ...shape };
      const billPaymentId = withPayment ? await receivedPayment() : null;
      const error = await captureError(() =>
        open({ ...(values as Partial<typeof drawerOpens.$inferInsert>), billPaymentId }),
      );
      expect(checkFailed(error, "drawer_opens_target_ck")).toBe(true);
    });

    it("refuses a bill payment open that also names a sale", async () => {
      const billPaymentId = await receivedPayment();
      await tenderFor(null);
      const [sale] = await inTx((tx) => tx.select({ id: sales.id }).from(sales).limit(1));
      const error = await captureError(() =>
        open({ reason: "bill_payment", billPaymentId, saleId: sale!.id }),
      );
      expect(checkFailed(error, "drawer_opens_target_ck")).toBe(true);
    });

    it("still accepts a manual open with neither sale nor bill payment", async () => {
      await open({ reason: "manual" });
    });
  });

  describe("drawer_opens: a card slip names its device and exactly one of a sale or a bill payment", () => {
    function open(values: Partial<typeof drawerOpens.$inferInsert>): Promise<unknown> {
      return inTx((tx) =>
        tx
          .insert(drawerOpens)
          .values({ deviceId, personId: PERSON, reason: "card_slip", ...values }),
      );
    }

    async function aSale(): Promise<string> {
      await tenderFor(null);
      const [sale] = await inTx((tx) =>
        tx.select({ id: sales.id }).from(sales).orderBy(desc(sales.invoiceNumber)).limit(1),
      );
      return sale!.id;
    }

    it("accepts a card slip naming the device and a sale", async () => {
      await open({ saleId: await aSale() });
    });

    it("accepts a card slip naming the device and a bill payment", async () => {
      await open({ billPaymentId: await receivedPayment() });
    });

    it("refuses a card slip naming neither a sale nor a bill payment", async () => {
      const error = await captureError(() => open({}));
      expect(checkFailed(error, "drawer_opens_target_ck")).toBe(true);
    });

    it("refuses a card slip naming both a sale and a bill payment", async () => {
      const saleId = await aSale();
      const billPaymentId = await receivedPayment();
      const error = await captureError(() => open({ saleId, billPaymentId }));
      expect(checkFailed(error, "drawer_opens_target_ck")).toBe(true);
    });

    it("refuses a card slip with no device", async () => {
      const saleId = await aSale();
      const error = await captureError(() => open({ deviceId: null, saleId }));
      expect(checkFailed(error, "drawer_opens_target_ck")).toBe(true);
    });
  });

  describe("bill_payments_guard_update: a received payment moves from an abandoned bill to the bill reopened from it", () => {
    async function aBill(status: "open" | "placed"): Promise<string> {
      const row = await seedWorkingOrder(suite.db, {
        ...DASHBOARD,
        nodeId,
        status: "open",
        openedAt: AT,
      });
      if (status === "placed")
        await run(sql`update working_orders set status = 'placed' where id = ${row.id}`);
      return row.id;
    }

    /**
     * A printed bill holding one payment, and an open bill: linked to the printed one while it is
     * still placed (unless `linked` is false), after which the printed bill is abandoned (unless
     * `abandon` is false) — the order Reopen bill takes.
     */
    async function reopened(
      payment: Partial<PaymentValues> = {},
      options: {
        linked?: boolean;
        abandon?: boolean;
        before?: (paymentId: string) => Promise<unknown>;
      } = {},
    ): Promise<{ printed: string; open: string; paymentId: string }> {
      const printed = await aBill("open");
      const paymentId = await receivedPayment({
        workingOrderId: printed,
        method: "cash",
        tendered: 1000,
        ...payment,
      });
      await options.before?.(paymentId);
      await run(sql`update working_orders set status = 'placed' where id = ${printed}`);
      const open = await aBill("open");
      if (options.linked !== false)
        await run(sql`update working_orders set reopened_from = ${printed} where id = ${open}`);
      if (options.abandon !== false)
        await run(sql`update working_orders set status = 'abandoned' where id = ${printed}`);
      return { printed, open, paymentId };
    }

    async function billOf(id: string): Promise<string> {
      const [row] = await inTx((tx) =>
        tx
          .select({ workingOrderId: billPayments.workingOrderId })
          .from(billPayments)
          .where(eq(billPayments.id, id)),
      );
      return row!.workingOrderId;
    }

    async function expectRefusedMove(
      { printed, open, paymentId }: { printed: string; open: string; paymentId: string },
      extra = "",
    ): Promise<void> {
      const error = await captureError(() =>
        updatePayment(paymentId, `working_order_id = '${open}'${extra}`),
      );
      expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
      expect(await billOf(paymentId)).toBe(printed);
    }

    it("a received payment moves from an abandoned bill to the bill reopened from it", async () => {
      const { open, paymentId } = await reopened();
      await updatePayment(paymentId, `working_order_id = '${open}'`);
      expect(await billOf(paymentId)).toBe(open);
    });

    it("a received card payment with a completed refund moves too", async () => {
      const { open, paymentId } = await reopened(
        { method: "card", tendered: null },
        { before: (id) => insertRefund(id, { state: "completed", completedAt: AT }) },
      );
      await updatePayment(paymentId, `working_order_id = '${open}'`);
      expect(await billOf(paymentId)).toBe(open);
    });

    it("…not to a bill reopened from another", async () => {
      await expectRefusedMove(await reopened({}, { linked: false }));
    });

    it("…not from a bill that is still placed", async () => {
      await expectRefusedMove(await reopened({}, { abandon: false }));
    });

    it("…not to a reopened bill that is no longer open", async () => {
      const move = await reopened();
      await run(sql`update working_orders set status = 'placed' where id = ${move.open}`);
      await expectRefusedMove(move);
    });

    it("…not a pending payment", async () => {
      await expectRefusedMove(
        await reopened({ method: "card", tendered: null, state: "pending", receivedAt: null }),
      );
    });

    it("…not one a tender names", async () => {
      await expectRefusedMove(await reopened({}, { before: (id) => tenderFor(id) }));
    });

    /** Records an advance for the payment, on the bill it was taken on, naming `advanceSaleId`. */
    async function advanceFor(paymentId: string, advanceSaleId: string): Promise<void> {
      const printed = await billOf(paymentId);
      await inTx((tx) =>
        tx
          .insert(billAdvances)
          .values({ workingOrderId: printed, advanceSaleId, billPaymentId: paymentId }),
      );
    }

    it("one that paid an advance moves, its advance's tender naming it, its bill_advances row unchanged", async () => {
      const { printed, open, paymentId } = await reopened(
        {},
        { before: async (id) => advanceFor(id, await tenderFor(id)) },
      );
      const before = await inTx((tx) => tx.select().from(billAdvances));
      await updatePayment(paymentId, `working_order_id = '${open}'`);
      expect(await billOf(paymentId)).toBe(open);
      const after = await inTx((tx) => tx.select().from(billAdvances));
      expect(after).toEqual(before);
      expect(after).toEqual([
        expect.objectContaining({ workingOrderId: printed, billPaymentId: paymentId }),
      ]);
    });

    it("…not one an advance names when its tender is another sale's", async () => {
      await expectRefusedMove(
        await reopened(
          {},
          {
            before: async (id) => {
              await tenderFor(id);
              await advanceFor(id, await tenderFor(null));
            },
          },
        ),
      );
    });

    it("…or when its tender's advance names another payment", async () => {
      await expectRefusedMove(
        await reopened(
          {},
          {
            before: async (id) => {
              const other = await receivedPayment({
                workingOrderId: await billOf(id),
                method: "cash",
                tendered: 1000,
              });
              await advanceFor(other, await tenderFor(id));
            },
          },
        ),
      );
    });

    it("…or is on a bill's own receipt", async () => {
      await expectRefusedMove(
        await reopened(
          {},
          {
            before: async (id) => advanceFor(id, await tenderFor(id, 1000, await billOf(id))),
          },
        ),
      );
    });

    it("…not one with a refund pending", async () => {
      await expectRefusedMove(
        await reopened({ method: "card", tendered: null }, { before: (id) => insertRefund(id) }),
      );
    });

    it.each([
      ["its applied amount", `, applied = 900`],
      ["its applied amount kept as tip", `, applied = 900, tip = 100`],
      ["its state", `, state = 'declined'`],
    ])("the move changes nothing else: not %s", async (_name, extra) => {
      await expectRefusedMove(await reopened({ applied: 1000, tendered: 1000 }), extra);
    });
  });

  describe("bill_payments_guard_update: a booking's payment moves once, from its own bill to the bill its advance names", () => {
    const SOURCES = ["own", "settled with a receipt", "abandoned", "placed", "open"] as const;
    const TARGETS = ["open", "open, reopened from it", "placed", "settled", "abandoned"] as const;
    const PAYMENTS = ["a guest's", "a booking's"] as const;
    const ADVANCES = [
      "no advance",
      "an advance on the target",
      "an advance on the source",
      "an advance on a third bill",
      "another payment's advance on the target",
    ] as const;
    type Status = "open" | "placed" | "settled" | "abandoned";

    async function bill(status: Status): Promise<string> {
      const settledAt = status === "settled" ? AT : null;
      const row = { ...DASHBOARD, nodeId, status, openedAt: AT, settledAt };
      return (await seedWorkingOrder(suite.db, row)).id;
    }

    async function setStatus(id: string, status: Status): Promise<void> {
      const settledAt = status === "settled" ? AT : null;
      await run(
        sql`update working_orders set status = ${status}, settled_at = ${settledAt} where id = ${id}`,
      );
    }

    async function pair(
      from: (typeof SOURCES)[number],
      to: (typeof TARGETS)[number],
    ): Promise<{ source: string; target: string }> {
      const ends = from === "own" || from === "settled with a receipt" ? "settled" : from;
      let source: string;
      let target: string;
      if (to === "open, reopened from it") {
        source = await bill("placed");
        target = await bill("open");
        await run(sql`update working_orders set reopened_from = ${source} where id = ${target}`);
        if (ends !== "placed") await setStatus(source, ends);
      } else {
        source = await bill(ends);
        target = await bill(to);
      }
      if (from === "settled with a receipt") await tenderFor(null, 1000, source);
      return { source, target };
    }

    const bookingCash = (workingOrderId: string, values: Partial<PaymentValues> = {}) =>
      receivedPayment({
        workingOrderId,
        method: "cash",
        tendered: 1000,
        bookingId: "a booking",
        ...values,
      });

    async function advance(workingOrderId: string, billPaymentId: string, advanceSaleId: string) {
      await inTx((tx) =>
        tx.insert(billAdvances).values({ workingOrderId, billPaymentId, advanceSaleId }),
      );
    }

    async function moves(id: string, set: string): Promise<boolean> {
      try {
        await updatePayment(id, set);
        return true;
      } catch (error) {
        if (!triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)) throw error;
        return false;
      }
    }

    it("of every pair of bills, only from its own settled bill, or as Reopen bill moves any payment", async () => {
      const allowed: string[] = [];
      for (const from of SOURCES)
        for (const to of TARGETS) {
          // A bill is reopened only from a printed one, so its source is never open.
          if (from === "open" && to === "open, reopened from it") continue;
          for (const whose of PAYMENTS)
            for (const named of ADVANCES) {
              const { source, target } = await pair(from, to);
              const id = await bookingCash(source, {
                bookingId: whose === "a booking's" ? "a booking" : null,
              });
              const receipt = await tenderFor(id);
              if (named === "an advance on the target") await advance(target, id, receipt);
              if (named === "an advance on the source") await advance(source, id, receipt);
              if (named === "an advance on a third bill")
                await advance(await bill("open"), id, receipt);
              if (named === "another payment's advance on the target") {
                const other = await bookingCash(target);
                await advance(target, other, await tenderFor(other));
              }
              if (await moves(id, `working_order_id = '${target}'`))
                allowed.push(`${from} to ${to}: ${whose}, ${named}`);
            }
        }
      expect(allowed).toEqual([
        "own to open: a booking's, an advance on the target",
        "own to open, reopened from it: a booking's, an advance on the target",
        "abandoned to open, reopened from it: a guest's, an advance on the target",
        "abandoned to open, reopened from it: a guest's, an advance on the source",
        "abandoned to open, reopened from it: a guest's, an advance on a third bill",
        "abandoned to open, reopened from it: a booking's, an advance on the target",
        "abandoned to open, reopened from it: a booking's, an advance on the source",
        "abandoned to open, reopened from it: a booking's, an advance on a third bill",
      ]);
    }, 60_000);

    type MoveCase = {
      payment?: Partial<PaymentValues>;
      tender?: "none" | "another sale's" | "on a bill's receipt";
      advanceOf?: "another payment";
      refund?: Partial<RefundValues>;
      also?: string;
    };
    const CARD = { method: "card", tendered: null } as const;
    it.each<[string, boolean, MoveCase]>([
      ["paid outside Waitron", true, { payment: { method: "outside_waitron", tendered: null } }],
      ["with no tender naming it", true, { tender: "none" }],
      ["part refunded", true, { payment: CARD, refund: { state: "completed", completedAt: AT } }],
      ["with a refund waiting", false, { payment: CARD, refund: {} }],
      [
        "still pending",
        false,
        { payment: { ...CARD, state: "pending", receivedAt: null }, tender: "none" },
      ],
      [
        "received in the same statement",
        false,
        {
          payment: { ...CARD, state: "pending", receivedAt: null },
          tender: "none",
          also: `, state = 'received', received_at = '${AT}'`,
        },
      ],
      [
        "with no tender, where the target's advance names another payment",
        false,
        { tender: "none", advanceOf: "another payment" },
      ],
      ["named by another sale's tender", false, { tender: "another sale's" }],
      ["whose receipt is a bill's own", false, { tender: "on a bill's receipt" }],
      ["losing money on the way", false, { also: ", applied = 900" }],
      ["losing its booking on the way", false, { also: ", booking_id = null" }],
    ])("a booking's payment %s moves: %s", async (_name, expected, given) => {
      const source = await bill("settled");
      const target = await bill("open");
      const id = await bookingCash(source, given.payment);
      let receipt = await tenderFor(null);
      if (given.tender !== "none") {
        const onBill = given.tender === "on a bill's receipt" ? await bill("settled") : null;
        const own = await tenderFor(id, 1000, onBill);
        if (given.tender !== "another sale's") receipt = own;
      }
      await advance(target, given.advanceOf ? await bookingCash(source) : id, receipt);
      if (given.refund) await insertRefund(id, given.refund);
      expect(await moves(id, `working_order_id = '${target}'${given.also ?? ""}`)).toBe(expected);
    });

    it("through its life: to the meal once its advance names it, then only to the bill reopened from the meal", async () => {
      const own = await bill("settled");
      const meal = await bill("open");
      const next = await bill("open");
      const id = await bookingCash(own);
      const receipt = await tenderFor(id);
      const to = (target: string) => moves(id, `working_order_id = '${target}'`);

      expect(await moves(id, "booking_id = 'another'")).toBe(false);
      expect(await moves(id, "booking_id = null")).toBe(false);
      expect(await to(meal)).toBe(false);
      await advance(meal, id, receipt);
      expect(await to(next)).toBe(false);
      expect(await to(meal)).toBe(true);
      expect(await to(own)).toBe(false);
      expect(await to(next)).toBe(false);
      await setStatus(meal, "placed");
      expect(await to(next)).toBe(false);
      await run(sql`update working_orders set reopened_from = ${meal} where id = ${next}`);
      expect(await to(next)).toBe(false);
      await setStatus(meal, "abandoned");
      expect(await to(next)).toBe(true);
    });
  });

  it("allows a phone advance email only for the linked sale, payment and address", async () => {
    const recipient = "payer@example.org";
    const pay = () =>
      receivedPayment({
        phoneId: "phone",
        remainingAfter: 500,
        receiptEmail: recipient,
        source: "customer",
        deviceId: null,
        requestedBy: null,
      });
    const payment = await pay();
    const other = await pay();
    const saleId = await tenderFor(payment, 1000, null, "customer", other);
    const db = suite.db;
    await db.insert(saleSettlements).values({ saleId, settledAt: AT });
    const link = (advanceSaleId: string, billPaymentId: string) =>
      db.insert(billAdvances).values({ workingOrderId: billId, advanceSaleId, billPaymentId });
    const email = (requestKey: string, address = recipient, target = saleId) =>
      db.insert(invoiceDeliveries).values({
        saleId: target,
        requestKey,
        generation: 1,
        medium: "email",
        recipient: address,
        designation: "original",
        status: "queued",
      });
    const refusal = "invoice_deliveries_person_ck";
    await expect(email(payment)).rejects.toThrow(refusal);
    const staffPayment = await pay();
    const staffSale = await tenderFor(staffPayment);
    await db.insert(saleSettlements).values({ saleId: staffSale, settledAt: AT });
    await link(staffSale, staffPayment);
    await expect(email(staffPayment, recipient, staffSale)).rejects.toThrow(refusal);
    await link(await tenderFor(null), other);
    await expect(email(other)).rejects.toThrow(refusal);
    await link(saleId, payment);
    await expect(email(other)).rejects.toThrow(refusal);
    await expect(email(payment, "other@example.org")).rejects.toThrow(refusal);
    await email(payment);
  });

  // Last, because a case above reads the whole of `bill_advances`.
  describe("bill_payments_guard_update: a tip set aside, or made of an advance's money", () => {
    const keptTip = (payment: string, amount: number, correction: string | null = null) =>
      run(sql`insert into bill_kept_tips
        (id, bill_payment_id, amount, kept_by, kept_at, invoice_correction_id)
        values (${newId()}, ${payment}, ${amount}, ${PERSON}, ${AT}, ${correction})`);

    /** Makes `change` to the payment, which the trigger allows or refuses as `allowed` says. */
    async function changes(payment: string, change: string, allowed: boolean) {
      const read = () => suite.db.select().from(billPayments).where(eq(billPayments.id, payment));
      const before = await read();
      if (allowed) return void (await updatePayment(payment, change));
      const error = await captureError(() => updatePayment(payment, change));
      expect(triggerRaised(error, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
      expect(await read()).toEqual(before);
    }

    type TipCase = { cancelled?: false; kept?: number; refunded?: true };
    it.each<[string, string, boolean, TipCase]>([
      ["the whole tip", "tip = 0, held = 300", true, {}],
      ["what staff did not keep of the tip", "tip = 100, held = 200", true, { kept: 100 }],
      ["meal money alone, uncancelled", "applied = 600, held = 400", true, { cancelled: false }],
      ["the tip, uncancelled", "tip = 0, held = 300", false, { cancelled: false }],
      ["part, the rest to the meal", "applied = 1200, tip = 0, held = 100", false, {}],
      ["a refunded tip", "tip = 0, held = 300", false, { refunded: true }],
      ["the whole tip, part kept by staff", "tip = 0, held = 300", false, { kept: 100 }],
      ["tip and meal money together", "applied = 900, tip = 0, held = 400", false, {}],
      ["the tip, part of it lost", "tip = 0, held = 100", false, {}],
    ])("a cancelled bill's tip set aside: %s", async (_name, change, allowed, made) => {
      const order = { ...DASHBOARD, nodeId, status: "placed", openedAt: AT } as const;
      const { id: workingOrderId } = await seedWorkingOrder(suite.db, order);
      const payment = await receivedPayment({ workingOrderId, applied: 1000, tip: 300 });
      if (made.cancelled !== false)
        await suite.db.insert(orderAmendments).values({
          workingOrderId,
          sequenceNo: 1,
          kind: "order_cancelled",
          actorId: PERSON,
          reason: "guest left",
          capturedBySource: "dashboard",
          capturedByNodeId: nodeId,
          eventAt: AT,
          eventOffsetMinutes: 120,
          entryHash: "A".repeat(64),
          isFirstEntry: true,
        });
      if (made.kept) await keptTip(payment, made.kept);
      if (made.refunded)
        await insertRefund(payment, {
          appliedAmount: 0,
          tipAmount: 300,
          state: "completed",
          completedAt: AT,
        });
      await changes(payment, change, allowed);
    });

    type AdvanceCase = {
      /** The kept tip before the change, 4.00 when not given; 0 for none. */
      kept?: number;
      /** That kept tip names no correction; `beside` is one more that names none. */
      unnamed?: true;
      beside?: number;
      method?: "booking_advance";
      tip?: number;
      state?: "discarded";
      otherReceipt?: true;
      /** The correction is of another payment's advance. */
      otherAdvance?: true;
      /** A move of the first 4.00 made before the kept tip `then`, if any, and the change. */
      moved?: { then?: number };
    };
    /** An advance of 20.00 on a closed bill, and a correction of its receipt or of another. */
    async function advanceOnClosedBill(made: AdvanceCase) {
      const { tip = 0, method = "cash", state = "open" } = made;
      const tendered = method === "cash" ? 2000 + tip : null;
      const { id: workingOrderId } = await seedWorkingOrder(suite.db, {
        ...DASHBOARD,
        nodeId,
        status: "settled",
        openedAt: AT,
        settledAt: AT,
      });
      const payment = await receivedPayment({
        workingOrderId,
        method,
        applied: 2000,
        tip,
        tendered,
      });
      const receipt = await tenderFor(payment, 2000 + tip, null, "device", undefined, tip);
      await suite.db
        .insert(billAdvances)
        .values({ workingOrderId, advanceSaleId: receipt, billPaymentId: payment });
      let corrected = receipt;
      if (made.otherReceipt) corrected = await tenderFor(null);
      if (made.otherAdvance) {
        const other = await receivedPayment({
          workingOrderId,
          method: "cash",
          applied: 2000,
          tip: 0,
          tendered: 2000,
        });
        corrected = await tenderFor(other, 2000);
        await suite.db
          .insert(billAdvances)
          .values({ workingOrderId, advanceSaleId: corrected, billPaymentId: other });
      }
      const [correction] = await suite.db
        .insert(invoiceCorrections)
        .values({
          ...DASHBOARD,
          originalSaleId: corrected,
          submissionId: newId(),
          fingerprint: "fingerprint",
          gross: 400,
          reason: "kept as a tip",
          requestedBy: PERSON,
          authorizedBy: MANAGER,
          viaOverride: false,
          nodeId,
          state,
          ...(state === "open" ? {} : { endedAt: AT, endedBy: MANAGER }),
        })
        .returning();
      return { payment, correction: correction!.id };
    }
    const FOUR = "applied = 1600, tip = 400";
    const EIGHT = "applied = 1200, tip = 800";

    it.each<[string, string, boolean, AdvanceCase]>([
      ["beside its receipt's open correction", FOUR, true, {}],
      ["the same of a booking's payment", FOUR, true, { method: "booking_advance" }],
      ["a second time, with its own kept tip", EIGHT, true, { moved: { then: 400 } }],
      ["on an advance with a tip of 2.00", "applied = 1600, tip = 600", true, { tip: 200 }],
      ["a second time, with the same kept tip", EIGHT, false, { moved: {} }],
      ["with no kept tip", FOUR, false, { kept: 0 }],
      ["with a kept tip naming no correction", FOUR, false, { unnamed: true }],
      ["with a kept tip of 3.00", FOUR, false, { kept: 300 }],
      ["in one move with a kept tip naming none", EIGHT, false, { beside: 400 }],
      ["beside another receipt's correction", FOUR, false, { otherReceipt: true }],
      ["beside another payment's advance's correction", FOUR, false, { otherAdvance: true }],
      ["beside a correction already ended", FOUR, false, { state: "discarded" }],
      ["and part of the money lost", "applied = 1500, tip = 400", false, {}],
    ])("an advance's money made a tip %s", async (_name, change, allowed, made) => {
      const { payment, correction } = await advanceOnClosedBill(made);
      const names = made.unnamed ? null : correction;
      if (made.kept !== 0) await keptTip(payment, made.kept ?? 400, names);
      if (made.beside) await keptTip(payment, made.beside);
      if (made.moved) await changes(payment, FOUR, true);
      if (made.moved?.then) await keptTip(payment, made.moved.then, names);
      await changes(payment, change, allowed);
    });

    it("a kept tip cannot name a correction that does not exist", async () => {
      const { payment } = await advanceOnClosedBill({});
      const error = await captureError(() => keptTip(payment, 400, "missing-correction"));
      expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
    });
  });
});
