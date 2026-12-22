import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../client.js";
import { checkFailed, refusalOn, triggerRaised } from "../constraint-target.js";
import { CORE_MIGRATIONS } from "../migrations.js";
import { CHECK_VIOLATION, FOREIGN_KEY_VIOLATION, UNIQUE_VIOLATION } from "../sql-state.js";
import { captureError } from "../testing/errors.js";
import {
  correctionReasonFor,
  seedDevice,
  seedNode,
  seedPerson,
  seedVenue,
  seedWorkingOrder,
} from "../testing/seed.js";
import { useVenueDb } from "../testing/venue-db.js";
import { isRefusal } from "../unique-violation.js";
import { billPayments } from "./bill-payments.js";
import { invoiceCorrectionRefunds } from "./invoice-correction-refunds.js";
import { invoiceCorrections } from "./invoice-corrections.js";
import { sales, tenders } from "./sales.js";
import { invoiceSeries } from "./series.js";
import { refunds } from "./refunds.js";

const AT = "2026-11-11T09:00:00.000Z";
const GHOST = "bbbbbbbb-0000-4000-8000-0000000000ff";
const GUARD = "invoice correction cannot make that change";

describe("invoice_corrections and invoice_correction_refunds", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  let db: Database;
  let deviceId: string;
  let nodeId: string;
  let originalSaleId: string;
  let correctiveSaleId: string;
  let tenderRefundId: string;
  let refunder: string;

  beforeEach(async () => {
    db = suite.db;
    await seedVenue(db, { name: "Fix", invoiceLocales: ["en"] });
    refunder = await seedPerson(db, { displayName: "Refund operator" });
    nodeId = await seedNode(db);
    ({ deviceId } = await seedDevice(db));
    const [series] = await db
      .insert(invoiceSeries)
      .values({ nodeId, code: "IC", purpose: "standard" })
      .returning();
    const sale = (invoiceNumber: number, total: number, correctsSaleId?: string) =>
      db
        .insert(sales)
        .values({
          source: "device",
          deviceId,
          nodeId,
          seriesId: series!.id,
          invoiceNumber,
          issuedAt: AT,
          issuedOffsetMinutes: 0,
          total,
          vatBreakdown: [],
          locale: "en",
          invoiceLocales: ["en"],
          fiscalBackend: "none",
          fiscalState: "not_applicable",
          correctsSaleId,
          correctionReason: correctionReasonFor({ correctsSaleId }),
        })
        .returning();
    const [original] = await sale(1, 1000);
    const [corrective] = await sale(2, -400, original!.id);
    const [tender] = await db
      .insert(tenders)
      .values({ saleId: original!.id, method: "cash", amount: 1000, settledAt: AT })
      .returning();
    const [refund] = await db
      .insert(refunds)
      .values({
        saleId: original!.id,
        tenderId: tender!.id,
        submissionId: randomUUID(),
        fingerprint: "leg",
        appliedAmount: 400,
        reason: "Wrong dish",
        requestedBy: refunder,
        authorizedBy: refunder,
        source: "device",
        deviceId,
        nodeId,
        method: "cash",
        state: "completed",
        completedAt: AT,
      })
      .returning();
    originalSaleId = original!.id;
    correctiveSaleId = corrective!.id;
    tenderRefundId = refund!.id;
  });

  const open = (values: Partial<typeof invoiceCorrections.$inferInsert> = {}) =>
    db
      .insert(invoiceCorrections)
      .values({
        originalSaleId,
        submissionId: randomUUID(),
        fingerprint: "f",
        gross: 400,
        lineIds: null,
        reason: "Wrong dish",
        requestedBy: refunder,
        authorizedBy: refunder,
        viaOverride: false,
        source: "device",
        deviceId,
        nodeId,
        state: "open",
        ...values,
      })
      .returning();

  const link = (invoiceCorrectionId: string, values: { tenderRefundId?: string } = {}) =>
    db
      .insert(invoiceCorrectionRefunds)
      .values({ invoiceCorrectionId, tenderRefundId, requestId: randomUUID(), ...values })
      .returning();

  it("refuses a customer as the maker of a correction request or its corrective invoice", async () => {
    const request = await captureError(() =>
      open({ source: "customer" as "device", deviceId: null }),
    );
    expect(checkFailed(request, "invoice_corrections_source_ck")).toBe(true);
    const [row] = await db.select().from(sales).where(eq(sales.id, correctiveSaleId));
    for (const change of [
      {},
      { correctsSaleId: null, correctionReason: null, creditsSaleId: originalSaleId },
    ]) {
      const error = await captureError(() =>
        db.insert(sales).values({
          ...row!,
          ...change,
          id: randomUUID(),
          invoiceNumber: 3,
          source: "customer",
          deviceId: null,
        }),
      );
      expect(checkFailed(error, "sales_customer_original_ck")).toBe(true);
    }
  });

  it("accepts origin dashboard with no device, and refuses it with one", async () => {
    const error = await captureError(() => open({ source: "dashboard" }));
    expect(checkFailed(error, "invoice_corrections_source_device_ck")).toBe(true);
    const [row] = await open({ source: "dashboard", deviceId: null });
    expect({ source: row!.source, deviceId: row!.deviceId }).toEqual({
      source: "dashboard",
      deviceId: null,
    });
  });

  it("keeps an open correction and its leg", async () => {
    const [correction] = await open({ lineIds: ["l1"] });
    const [leg] = await link(correction!.id);
    const [read] = await db
      .select()
      .from(invoiceCorrections)
      .where(eq(invoiceCorrections.id, correction!.id));
    expect(read).toMatchObject({
      originalSaleId,
      gross: 400,
      lineIds: ["l1"],
      state: "open",
      correctiveSaleId: null,
      endedAt: null,
      endedBy: null,
    });
    const [readLeg] = await db
      .select()
      .from(invoiceCorrectionRefunds)
      .where(eq(invoiceCorrectionRefunds.id, leg!.id));
    expect(readLeg).toMatchObject({ invoiceCorrectionId: correction!.id, tenderRefundId });
    expect(Date.parse(readLeg!.createdAt)).not.toBeNaN();
  });

  it("refuses a correction or a leg naming a missing sale, correction or refund", async () => {
    const original = await captureError(() => open({ originalSaleId: GHOST }));
    expect(isRefusal(original, FOREIGN_KEY_VIOLATION)).toBe(true);
    const corrective = await captureError(() =>
      open({ state: "filed", correctiveSaleId: GHOST, endedAt: AT }),
    );
    expect(isRefusal(corrective, FOREIGN_KEY_VIOLATION)).toBe(true);
    const correction = await captureError(() => link(GHOST));
    expect(isRefusal(correction, FOREIGN_KEY_VIOLATION)).toBe(true);
    const [written] = await open();
    const refund = await captureError(() => link(written!.id, { tenderRefundId: GHOST }));
    expect(isRefusal(refund, FOREIGN_KEY_VIOLATION)).toBe(true);
  });

  it.each(["requestedBy", "authorizedBy"] as const)("refuses an unknown %s", async (field) => {
    const error = await captureError(() => open({ [field]: GHOST }));
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
  });

  it("refuses to discard a correction under an unknown person", async () => {
    const [written] = await open();
    const error = await captureError(() =>
      db
        .update(invoiceCorrections)
        .set({ state: "discarded", endedAt: AT, endedBy: GHOST })
        .where(eq(invoiceCorrections.id, written!.id)),
    );
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
  });

  it("links a sale refund to a correction and refuses a bill refund", async () => {
    const order = await seedWorkingOrder(db);
    const [payment] = await db
      .insert(billPayments)
      .values({
        workingOrderId: order.id,
        submissionId: randomUUID(),
        fingerprint: "bill cash",
        kind: "contribution",
        method: "cash",
        applied: 500,
        tendered: 500,
        state: "received",
        source: "device",
        deviceId,
        requestedBy: refunder,
        receivedAt: AT,
      })
      .returning();
    const [billRefund] = await db
      .insert(refunds)
      .values({
        billPaymentId: payment!.id,
        submissionId: randomUUID(),
        fingerprint: "bill refund",
        method: "cash",
        appliedAmount: 400,
        reason: "Wrong dish",
        requestedBy: refunder,
        authorizedBy: refunder,
        source: "device",
        deviceId,
        nodeId,
        state: "completed",
        completedAt: AT,
      })
      .returning();
    const [correction] = await open();
    const error = await captureError(() =>
      link(correction!.id, { tenderRefundId: billRefund!.id }),
    );
    expect(triggerRaised(error, "an invoice correction refund must name a sale refund")).toBe(true);
    const [saleLink] = await link(correction!.id);
    expect(saleLink).toMatchObject({ tenderRefundId });
  });

  it("refuses a second open correction for one sale, and allows one once the first is filed", async () => {
    const [first] = await open();
    const second = await captureError(() => open());
    expect(
      refusalOn(second, UNIQUE_VIOLATION, {
        table: "invoice_corrections",
        columns: ["original_sale_id"],
      }),
    ).toBe(true);
    await db
      .update(invoiceCorrections)
      .set({ state: "filed", correctiveSaleId, endedAt: AT })
      .where(eq(invoiceCorrections.id, first!.id));
    const [next] = await open();
    expect(next!.state).toBe("open");
  });

  it("keeps the approved allocation fixed when the correction files", async () => {
    const [row] = await open();
    const changed = await captureError(() =>
      db.run(sql`
      update invoice_corrections set state = 'filed', corrective_sale_id = ${correctiveSaleId},
        ended_at = ${AT}, allocation = '{}' where id = ${row!.id}
    `),
    );
    expect(triggerRaised(changed, GUARD)).toBe(true);
  });

  it("moves an open correction once, and refuses every other change and every delete", async () => {
    const [written] = await open();
    const filedWithoutSale = await captureError(() =>
      db.run(
        sql`update invoice_corrections set state = 'filed', ended_at = ${AT} where id = ${written!.id}`,
      ),
    );
    expect(isRefusal(filedWithoutSale, CHECK_VIOLATION)).toBe(true);
    await db
      .update(invoiceCorrections)
      .set({ state: "discarded", endedAt: AT, endedBy: refunder })
      .where(eq(invoiceCorrections.id, written!.id));
    const reopen = await captureError(() =>
      db.run(
        sql`update invoice_corrections set state = 'open', ended_at = null, ended_by = null where id = ${written!.id}`,
      ),
    );
    expect(triggerRaised(reopen, GUARD)).toBe(true);
    const gross = await captureError(() =>
      db.run(sql`update invoice_corrections set gross = 500 where id = ${written!.id}`),
    );
    expect(triggerRaised(gross, GUARD)).toBe(true);
    const remove = await captureError(() =>
      db.run(sql`delete from invoice_corrections where id = ${written!.id}`),
    );
    expect(triggerRaised(remove, "an invoice correction is never deleted")).toBe(true);
    const close = await captureError(() =>
      db.run(sql`update invoice_corrections set state = 'closed' where id = ${written!.id}`),
    );
    expect(triggerRaised(close, GUARD)).toBe(true);
    const [filed] = await open();
    await db
      .update(invoiceCorrections)
      .set({ state: "filed", correctiveSaleId, endedAt: AT })
      .where(eq(invoiceCorrections.id, filed!.id));
    const repoint = await captureError(() =>
      db.run(
        sql`update invoice_corrections set corrective_sale_id = ${originalSaleId} where id = ${filed!.id}`,
      ),
    );
    expect(triggerRaised(repoint, GUARD)).toBe(true);
  });

  it("keeps the way staff chose for the corrective, and refuses a change of it", async () => {
    const chosen = { medium: "print" as const, printerId: GHOST };
    const [written] = await open({ delivery: chosen });
    const [unchosen] = await open({ originalSaleId: correctiveSaleId });
    const read = await db
      .select({ id: invoiceCorrections.id, delivery: invoiceCorrections.delivery })
      .from(invoiceCorrections);
    expect(read).toEqual(
      expect.arrayContaining([
        { id: written!.id, delivery: chosen },
        { id: unchosen!.id, delivery: null },
      ]),
    );
    for (const [id, to] of [
      [written!.id, sql`${JSON.stringify({ medium: "email", recipient: "a@b.es" })}`],
      [written!.id, sql`null`],
      [unchosen!.id, sql`${JSON.stringify(chosen)}`],
    ] as const) {
      const change = await captureError(() =>
        db.run(
          sql`update invoice_corrections set state = 'filed', corrective_sale_id = ${correctiveSaleId}, ended_at = ${AT}, delivery = ${to} where id = ${id}`,
        ),
      );
      expect(triggerRaised(change, GUARD)).toBe(true);
    }
    await db
      .update(invoiceCorrections)
      .set({ state: "filed", correctiveSaleId, endedAt: AT })
      .where(eq(invoiceCorrections.id, written!.id));
    const [filed] = await db
      .select({ delivery: invoiceCorrections.delivery })
      .from(invoiceCorrections)
      .where(eq(invoiceCorrections.id, written!.id));
    expect(filed!.delivery).toEqual(chosen);
  });

  it("keeps the customer stored at the press, and refuses a change of it", async () => {
    const customer = {
      taxId: "B99999999",
      legalName: "Acme Corp SL",
      countryCode: "ES",
    };
    const [written] = await open({ customer });
    const [unchosen] = await open({ originalSaleId: correctiveSaleId });
    const read = await db
      .select({ id: invoiceCorrections.id, customer: invoiceCorrections.customer })
      .from(invoiceCorrections);
    expect(read).toEqual(
      expect.arrayContaining([
        { id: written!.id, customer },
        { id: unchosen!.id, customer: null },
      ]),
    );
    for (const [id, to] of [
      [written!.id, sql`${JSON.stringify({ ...customer, legalName: "Acme SL" })}`],
      [written!.id, sql`null`],
      [unchosen!.id, sql`${JSON.stringify(customer)}`],
    ] as const) {
      const change = await captureError(() =>
        db.run(
          sql`update invoice_corrections set state = 'filed', corrective_sale_id = ${correctiveSaleId}, ended_at = ${AT}, customer = ${to} where id = ${id}`,
        ),
      );
      expect(triggerRaised(change, GUARD)).toBe(true);
    }
    await db
      .update(invoiceCorrections)
      .set({ state: "filed", correctiveSaleId, endedAt: AT })
      .where(eq(invoiceCorrections.id, written!.id));
    const [filed] = await db
      .select({ customer: invoiceCorrections.customer })
      .from(invoiceCorrections)
      .where(eq(invoiceCorrections.id, written!.id));
    expect(filed!.customer).toEqual(customer);
  });

  it("names who ended a discarded or closed correction, and nobody while it is open", async () => {
    const openedWithEnder = await captureError(() => open({ endedBy: refunder }));
    expect(isRefusal(openedWithEnder, CHECK_VIOLATION)).toBe(true);
    const [written] = await open();
    for (const state of ["discarded", "closed"] as const) {
      const nobody = await captureError(() =>
        db
          .update(invoiceCorrections)
          .set({ state, endedAt: AT })
          .where(eq(invoiceCorrections.id, written!.id)),
      );
      expect(isRefusal(nobody, CHECK_VIOLATION)).toBe(true);
    }
  });

  it("refuses a second link for one refund, and update, delete or insert-or-replace of a link", async () => {
    const [correction] = await open();
    const [written] = await link(correction!.id);
    const second = await captureError(() => link(correction!.id));
    expect(
      refusalOn(second, UNIQUE_VIOLATION, {
        table: "invoice_correction_refunds",
        columns: ["tender_refund_id"],
      }),
    ).toBe(true);
    const raised = "invoice_correction_refunds is append-only";
    const update = await captureError(() =>
      db.run(
        sql`update invoice_correction_refunds set request_id = 'other' where id = ${written!.id}`,
      ),
    );
    expect(triggerRaised(update, raised)).toBe(true);
    const remove = await captureError(() =>
      db.run(sql`delete from invoice_correction_refunds where id = ${written!.id}`),
    );
    expect(triggerRaised(remove, raised)).toBe(true);
    const replace = await captureError(() =>
      db.run(
        sql`insert or replace into invoice_correction_refunds select * from invoice_correction_refunds where id = ${written!.id}`,
      ),
    );
    expect(triggerRaised(replace, raised)).toBe(true);
  });
});
