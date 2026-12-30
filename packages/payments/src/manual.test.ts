import { seedPerson } from "@waitron/db/testing/seed.js";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { CORE_MIGRATIONS, billPayments } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { decimal, deviceOrigin } from "@waitron/shared";
import { PAYMENTS_MIGRATIONS } from "./migrations.js";
import { MANUAL_PROVIDER, recordManualCardPayment, recordManualRefund } from "./manual.js";
import { freshNif, seedWorkingOrder } from "../test/seed.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, PAYMENTS_MIGRATIONS] });

const SETTLED = new Date("2026-07-23T09:00:00Z");

describe("recordManualCardPayment", () => {
  it("stores the device the card payment was keyed on", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    await seedPerson(suite.db, {
      id: "22222222-2222-4222-8222-222222222222",
      displayName: "Starter",
    });
    const result = await suite.db.transaction((tx) =>
      recordManualCardPayment(tx, {
        origin: deviceOrigin(seeded.deviceId),
        workingOrderId: seeded.workingOrderId,
        nodeId: seeded.nodeId,
        amount: decimal("12.10"),
        settledAt: SETTLED,
        requestedBy: "22222222-2222-4222-8222-222222222222",
      }),
    );
    const rows = await suite.db.execute<{ source: string | null; device_id: string | null }>(
      sql`select source, device_id, requested_by from payments where payment_ref = ${result.paymentRef}`,
    );
    expect(rows.rows[0]).toEqual({
      source: "device",
      device_id: seeded.deviceId,
      requested_by: "22222222-2222-4222-8222-222222222222",
    });
  });

  it("writes a captured row under the manual provider, with external_ref and a minted manual- ref", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    const result = await suite.db.transaction((tx) =>
      recordManualCardPayment(tx, {
        origin: deviceOrigin(seeded.deviceId),
        workingOrderId: seeded.workingOrderId,
        nodeId: seeded.nodeId,
        amount: decimal("12.10"),
        settledAt: SETTLED,
        externalRef: "OP-000123",
      }),
    );
    expect(result.provider).toBe("manual");
    expect(result.paymentRef.startsWith("manual-")).toBe(true);
    expect(result.settledAt).toBe(SETTLED);

    const rows = await suite.db.execute<{
      provider: string;
      state: string;
      amount: number;
      external_ref: string | null;
      settled_at: string | null;
    }>(sql`
      select provider, state, amount, external_ref, settled_at
      from payments where payment_ref = ${result.paymentRef}
    `);
    // Read straight from the column, so the amount is the stored count of cents, not "12.10".
    expect(rows.rows[0]).toMatchObject({
      provider: "manual",
      state: "captured",
      amount: 1210,
      external_ref: "OP-000123",
    });
    expect(rows.rows[0].settled_at).not.toBeNull();
    expect(new Date(rows.rows[0].settled_at as string).getTime()).toBe(SETTLED.getTime());
  });

  it("leaves external_ref null when the operation number is not supplied", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    const result = await suite.db.transaction((tx) =>
      recordManualCardPayment(tx, {
        origin: deviceOrigin(seeded.deviceId),
        workingOrderId: seeded.workingOrderId,
        nodeId: seeded.nodeId,
        amount: decimal("5.00"),
        settledAt: SETTLED,
      }),
    );
    const rows = await suite.db.execute<{ external_ref: string | null }>(
      sql`select external_ref from payments where payment_ref = ${result.paymentRef}`,
    );
    expect(rows.rows[0].external_ref).toBeNull();
  });
});

describe("recordManualRefund", () => {
  it("records a refund under the manual provider and advances the payment to refunded", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    const authorizedBy = "11111111-1111-1111-1111-111111111111";
    await seedPerson(suite.db, { id: authorizedBy, displayName: "Refund authoriser" });
    const paid = await suite.db.transaction((tx) =>
      recordManualCardPayment(tx, {
        origin: deviceOrigin(seeded.deviceId),
        workingOrderId: seeded.workingOrderId,
        nodeId: seeded.nodeId,
        amount: decimal("20.00"),
        settledAt: SETTLED,
      }),
    );
    const refunded = await suite.db.transaction((tx) =>
      recordManualRefund(tx, {
        paymentRef: paid.paymentRef,
        amount: decimal("20.00"),
        authorizedBy,
        at: new Date("2026-12-31T19:00:00.000Z"),
      }),
    );
    expect(refunded.state).toBe("refunded");

    const rows = await suite.db.execute<{
      provider: string;
      amount: number;
      authorized_by: string | null;
      created_at: string;
    }>(sql`
      select payments.provider, payment_refunds.amount, authorized_by, payment_refunds.created_at from payment_refunds
      join payments on payments.id = payment_refunds.payment_id where payments.payment_ref = ${paid.paymentRef}
    `);
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]).toMatchObject({
      provider: "manual",
      amount: 2000,
      authorized_by: authorizedBy,
      created_at: "2026-12-31T19:00:00.000Z",
    });
  });

  it("caps each previously paid terminal refund at the charge even when their sum exceeds it", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    const { paymentRef } = await suite.db.transaction((tx) =>
      recordManualCardPayment(tx, {
        origin: deviceOrigin(seeded.deviceId),
        workingOrderId: seeded.workingOrderId,
        nodeId: seeded.nodeId,
        amount: decimal("34.00"),
        settledAt: SETTLED,
      }),
    );
    const record = (amount: string, alreadyPaid = true) =>
      suite.db.transaction((tx) =>
        recordManualRefund(tx, { paymentRef, amount: decimal(amount), at: SETTLED, alreadyPaid }),
      );
    await record("20.00", false);
    await expect(record("20.00", false)).rejects.toMatchObject({
      code: "payment.refund_exceeds_capture",
    });
    await expect(record("34.01")).rejects.toMatchObject({ code: "payment.refund_exceeds_capture" });
    expect((await record("20.00")).state).toBe("refunded");
    await expect(record("1.00", false)).rejects.toMatchObject({ code: "payment.not_refundable" });
    expect((await record("34.00")).state).toBe("refunded");
  });

  it("exposes the sentinel provider id as MANUAL_PROVIDER", () => {
    expect(MANUAL_PROVIDER).toBe("manual");
  });
});

describe("recordManualCardPayment for a bill payment", () => {
  it("links the captured row to the bill payment it was given", async () => {
    const seeded = await seedWorkingOrder(suite.db, freshNif());
    const [bill] = await suite.db
      .insert(billPayments)
      .values({
        workingOrderId: seeded.workingOrderId,
        source: "device",
        deviceId: seeded.deviceId,
        submissionId: "submission",
        fingerprint: "fingerprint",
        kind: "contribution",
        method: "card",
        applied: 1210,
        state: "received",
        receivedAt: SETTLED.toISOString(),
        requestedBy: await seedPerson(suite.db),
      })
      .returning({ id: billPayments.id });
    const result = await suite.db.transaction((tx) =>
      recordManualCardPayment(tx, {
        origin: deviceOrigin(seeded.deviceId),
        workingOrderId: seeded.workingOrderId,
        nodeId: seeded.nodeId,
        amount: decimal("12.10"),
        settledAt: SETTLED,
        billPaymentId: bill!.id,
      }),
    );
    const rows = await suite.db.execute<{ bill_payment_id: string | null }>(
      sql`select bill_payment_id from payments where payment_ref = ${result.paymentRef}`,
    );
    expect(rows.rows[0]!.bill_payment_id).toBe(bill!.id);
  });
});
