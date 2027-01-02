import { handoverActivations } from "./handover/activations.js";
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
import { billAdvances } from "./bill-advances.js";
import { billReopenings } from "./bill-reopenings.js";
import { billPayments } from "./bill-payments.js";
import { invoiceCorrectionRefunds } from "./invoice-correction-refunds.js";
import { invoiceCorrections } from "./invoice-corrections.js";
import { collectionSchedule } from "./orders.js";
import { invoiceDeliveries } from "./invoice-deliveries.js";
import { saleVoids } from "./sale-voids.js";
import { sales, saleSettlements, tenders } from "./sales.js";
import { invoiceSeries } from "./series.js";
import { refunds } from "./refunds.js";

const AT = "2026-11-11T09:00:00.000Z";
const GHOST = "bbbbbbbb-0000-4000-8000-0000000000ff";
const CUSTOMER_GUARD = "customer correction requires a matching cancelled collection and refund";
const GUARD = "invoice correction cannot make that change";

const vat = (...rows: [rate: string, base: string, tax: string][]) =>
  rows.map(([rate, base, tax]) => ({ rate, base, tax }));
const WHOLE_VAT = vat(["10.00", "-5.45", "-0.55"], ["21.00", "-3.31", "-0.69"]);
const REST_VAT = vat(["10.00", "-3.63", "-0.37"], ["21.00", "-3.31", "-0.69"]);

// A 10.00 receipt at two rates. 2.00 went back earlier, and the guest's cancellation returns 8.00.
const AFTER_PART_REFUND = {
  returned: 200,
  corrected: 200,
  correctedVat: vat(["10.00", "-1.82", "-0.18"]),
  replaced: false,
  failed: 0,
  pending: 0,
  refund: 800,
  gross: 800,
  total: 800,
  vat: REST_VAT as Partial<(typeof REST_VAT)[number]>[],
};
const WHOLE = { refund: 1000, gross: 1000, total: 1000, vat: WHOLE_VAT };
const EARLIER: Record<string, Partial<typeof AFTER_PART_REFUND>> = {
  "earlier part correction": {},
  "earlier part correction and a failed refund": { failed: 300 },
  "earlier correction without its refund": { returned: 0 },
  "earlier refund without its correction": { corrected: 0 },
  "earlier refund larger than its correction": { returned: 300, refund: 700 },
  "more than is left": WHOLE,
  "VAT left at one rate": {
    vat: vat(["10.00", "-5.45", "-0.55"], ["21.00", "-1.65", "-0.35"]),
  },
  "total unlike its VAT": { returned: 300, refund: 700, gross: 700, total: 700 },
  "a rate in two rows": {
    vat: vat(["10.00", "-3.00", "-0.30"], ["10.00", "-0.63", "-0.07"], ["21.00", "-3.31", "-0.69"]),
  },
  "a zero rate without its tax": { vat: [...REST_VAT, { rate: "0.00", base: "0.00" }] },
  "a zero rate without its base": { vat: [...REST_VAT, { rate: "0.00", tax: "0.00" }] },
  "another refund pending": { pending: 100 },
  "earlier replacement": {
    ...WHOLE,
    returned: 0,
    corrected: 1000,
    correctedVat: WHOLE_VAT,
    replaced: true,
  },
};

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

  const guest = {
    source: "customer",
    deviceId: null,
    requestedBy: null,
    authorizedBy: null,
  } as const;

  it.each([
    "matched",
    "free side",
    "ordinary series",
    "no record",
    "wrong rate",
    "wrong base",
    "wrong tax",
    "duplicate rate",
    "wrong VAT",
    "empty VAT",
    "wrong reason",
    "voided",
    "credited",
    "staff sale",
    "staff payment",
    "closed request",
    "second tender",
    "second refund",
    "released",
    "uncancelled",
    "handed over",
    "took filing back",
    "another box handed over",
    "pending",
    "unlinked",
    "short",
    "wrong total",
    "wrong gross",
    "staff request",
    "staff approver",
    "other tender",
    "extra linked refund",
    "different cancellation time",
    ...Object.keys(EARLIER),
  ])(
    "checks a customer corrective against its cancellation and card refund: %s",
    async (scenario) => {
      const handover = ["handed over", "took filing back", "another box handed over"].includes(
        scenario,
      );
      const part = EARLIER[scenario] && { ...AFTER_PART_REFUND, ...EARLIER[scenario] };
      const order = await seedWorkingOrder(db);
      await db.insert(collectionSchedule).values({
        orderId: order.id,
        wantedAt: AT,
        countedAt: AT,
        prepareAt: AT,
        name: "Sam",
        email: "sam@example.org",
        language: "en",
        cancelledAt: handover || scenario === "uncancelled" ? null : AT,
        releasedAt: scenario === "released" ? AT : null,
      });
      const [base] = await db.select().from(sales).where(eq(sales.id, originalSaleId));
      const sale = {
        ...base!,
        source: scenario === "staff sale" ? ("device" as const) : ("customer" as const),
        deviceId: scenario === "staff sale" ? deviceId : null,
        vatBreakdown: part
          ? vat(["10.00", "5.45", "0.55"], ["21.00", "3.31", "0.69"])
          : [
              { rate: "10.00", base: "9.09", tax: "0.91" },
              ...(scenario === "free side" ? [{ rate: "4.00", base: "0.00", tax: "0.00" }] : []),
            ],
        id: randomUUID(),
        invoiceNumber: 3,
        workingOrderId: order.id,
      };
      await db.insert(sales).values(sale);
      const [payment] = await db
        .insert(billPayments)
        .values({
          workingOrderId: order.id,
          submissionId: randomUUID(),
          fingerprint: "online",
          receiptEmail: scenario === "staff payment" ? null : "sam@example.org",
          kind: "contribution",
          method: "card",
          applied: 1000,
          state: "received",
          source: scenario === "staff payment" ? "device" : "customer",
          requestedBy: scenario === "staff payment" ? refunder : null,
          deviceId: scenario === "staff payment" ? deviceId : null,
          receivedAt: AT,
        })
        .returning();
      const [card] = await db
        .insert(tenders)
        .values({
          saleId: sale.id,
          method: "card",
          amount: 1000,
          settledAt: AT,
          billPaymentId: payment!.id,
        })
        .returning();
      const [request] = await open({
        ...(scenario === "staff request" ? {} : guest),
        originalSaleId: sale.id,
        gross: part?.gross ?? (scenario === "wrong gross" ? 999 : 1000),
      });
      const [other] = await db.select().from(tenders).where(eq(tenders.saleId, originalSaleId));
      const pending = scenario === "pending";
      const [refund] = await db
        .insert(refunds)
        .values({
          ...guest,
          nodeId,
          saleId: sale.id,
          tenderId: scenario === "other tender" ? other!.id : card!.id,
          submissionId: randomUUID(),
          fingerprint: "full",
          appliedAmount: part?.refund ?? (scenario === "short" ? 999 : 1000),
          reason: "Cancelled",
          method: "card",
          provider: "stripe",
          providerPaymentRef: "pi_online",
          state: pending ? "pending" : "completed",
          createdAt: scenario === "different cancellation time" ? "2026-11-11T08:59:00.000Z" : AT,
          completedAt: pending ? null : AT,
        })
        .returning();
      if (scenario !== "unlinked") await link(request!.id, { tenderRefundId: refund!.id });
      if (scenario === "extra linked refund") await link(request!.id);
      if (scenario === "voided")
        await db.insert(saleVoids).values({ saleId: sale.id, voidedAt: AT, reason: "Mistake" });
      if (scenario === "credited")
        await db.insert(sales).values({
          ...base!,
          id: randomUUID(),
          invoiceNumber: 4,
          creditsSaleId: sale.id,
          total: -1000,
        });
      if (scenario === "closed request")
        await db
          .update(invoiceCorrections)
          .set({ state: "closed", endedAt: AT, endedBy: refunder })
          .where(eq(invoiceCorrections.id, request!.id));
      if (scenario === "second tender")
        await db
          .insert(tenders)
          .values({ saleId: sale.id, method: "cash", amount: 100, settledAt: AT });
      if (scenario === "second refund")
        await db
          .insert(refunds)
          .values({ ...refund!, id: randomUUID(), submissionId: randomUUID() });
      if (part) {
        for (const state of ["completed", "failed", "pending"] as const) {
          const appliedAmount = state === "completed" ? part.returned : part[state];
          if (appliedAmount === 0) continue;
          await db.insert(refunds).values({
            ...refund!,
            id: randomUUID(),
            submissionId: randomUUID(),
            source: "device",
            deviceId,
            requestedBy: refunder,
            authorizedBy: refunder,
            appliedAmount,
            state,
            completedAt: state === "completed" ? AT : null,
            failedAt: state === "failed" ? AT : null,
          });
        }
        const correction = {
          ...base!,
          id: randomUUID(),
          invoiceNumber: 4,
          correctsSaleId: sale.id,
          correctionReason: "article_80" as const,
          total: -part.corrected,
          vatBreakdown: part.correctedVat,
        };
        if (part.corrected > 0) await db.insert(sales).values(correction);
        if (part.replaced)
          await db.insert(sales).values({
            ...correction,
            id: randomUUID(),
            invoiceNumber: 5,
            correctionReason: "other",
            replacesOriginal: true,
            total: sale.total,
            vatBreakdown: sale.vatBreakdown,
          });
      }
      const [series] = await db
        .insert(invoiceSeries)
        .values({ nodeId, code: "CR", purpose: "corrective" })
        .returning();
      const issue = (invoiceNumber: number) =>
        db
          .insert(sales)
          .values({
            ...sale,
            seriesId: scenario === "ordinary series" ? sale.seriesId : series!.id,
            fiscalState: scenario === "no record" ? "not_applicable" : "recorded",
            source: "customer",
            deviceId: null,
            id: randomUUID(),
            invoiceNumber,
            workingOrderId: null,
            correctsSaleId: sale.id,
            authorizedBy: scenario === "staff approver" ? refunder : null,
            correctionReason: scenario === "wrong reason" ? "other" : "article_80",
            vatBreakdown:
              (part?.vat as typeof REST_VAT | undefined) ??
              (scenario === "wrong VAT"
                ? [{ rate: "4.00", base: "-9.62", tax: "-0.38" }]
                : scenario === "empty VAT"
                  ? []
                  : [
                      {
                        rate: scenario === "wrong rate" ? "4.00" : "10.00",
                        base: scenario === "wrong base" ? "-9.08" : "-9.09",
                        tax: scenario === "wrong tax" ? "-0.90" : "-0.91",
                      },
                      ...(scenario === "duplicate rate"
                        ? [{ rate: "10.00", base: "-9.09", tax: "-0.91" }]
                        : []),
                    ]),
            total: part ? -part.total : scenario === "wrong total" ? -999 : -1000,
          })
          .returning();
      if (handover) {
        const other = await seedNode(db);
        const activate = (sourceNodeId: string, destinationNodeId: string) =>
          db.insert(handoverActivations).values({
            operationId: randomUUID(),
            scenario: "emergency",
            sourceNodeId,
            destinationNodeId,
            personId: refunder,
            activatedAt: AT,
            evidence: {
              purpose: "waitron.handover.declaration.v1",
              body: {},
              signerNodeId: destinationNodeId,
              signature: "signature",
            },
          });
        await activate(scenario === "another box handed over" ? await seedNode(db) : nodeId, other);
        if (scenario === "took filing back") await activate(other, nodeId);
        if (scenario === "handed over") {
          expect(await issue(4)).toMatchObject([{ correctsSaleId: sale.id, total: -1000 }]);
          return;
        }
      }
      if (scenario.startsWith("earlier part correction"))
        expect(await issue(4)).toMatchObject([{ correctsSaleId: sale.id, total: -800 }]);
      if (scenario === "matched" || scenario === "free side") {
        await db.insert(saleSettlements).values({ saleId: sale.id, settledAt: AT });
        const [corrective] = await issue(4);
        expect(corrective).toMatchObject({ correctsSaleId: sale.id, total: -1000 });
        const send = (saleId: string, generation: number, recipient: string) =>
          db
            .insert(invoiceDeliveries)
            .values({
              saleId,
              requestKey: randomUUID(),
              generation,
              recipient,
              medium: "email",
              designation: "original",
              status: generation === 1 ? "failed" : "sent",
            })
            .returning();
        const address = "sam@example.org";
        const refusal = "invoice_deliveries_person_ck";
        await expect(send(corrective!.id, 1, address)).rejects.toThrow(refusal);
        await send(sale.id, 1, address);
        await db.insert(invoiceDeliveries).values({
          saleId: sale.id,
          requestKey: randomUUID(),
          generation: 2,
          recipient: "other@example.org",
          medium: "email",
          designation: "duplicate",
          personId: refunder,
          status: "sent",
        });
        for (const generation of [1, 2]) {
          await expect(send(corrective!.id, generation, "other@example.org")).rejects.toThrow(
            refusal,
          );
          expect(await send(corrective!.id, generation, address)).toMatchObject([
            { personId: null, recipient: address, generation },
          ]);
        }
      }
      expect(triggerRaised(await captureError(() => issue(5)), CUSTOMER_GUARD)).toBe(true);
    },
  );

  it("keeps customer requests free of staff, overrides, selected lines and tax details", async () => {
    for (const change of [
      { requestedBy: refunder },
      { authorizedBy: refunder },
      { viaOverride: true },
      { lineIds: ["line"] },
      { allocation: { line: { count: 1, cents: 400 } } },
      { customer: { taxId: "123", legalName: "Example", countryCode: "ES" } },
      { source: "dashboard" as const },
    ]) {
      const error = await captureError(() => open({ ...guest, ...change }));
      expect(checkFailed(error, "invoice_corrections_actor_ck")).toBe(true);
    }
  });

  it("stores customer attribution without a staff member", async () => {
    const [row] = await open(guest);
    expect(row).toMatchObject(guest);
  });

  it("refuses staff IDs on a customer request, unrelated corrections and advance credits", async () => {
    const request = await captureError(() => open({ source: "customer", deviceId: null }));
    expect(checkFailed(request, "invoice_corrections_actor_ck")).toBe(true);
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
      if (change.correctsSaleId === null)
        expect(checkFailed(error, "sales_customer_original_ck")).toBe(true);
      else expect(triggerRaised(error, CUSTOMER_GUARD)).toBe(true);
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

  it.each([
    "cash",
    "card",
    "closed again",
    "another bill",
    "unsettled",
    "reopened",
    "receipt",
    "advance",
    "held",
    "pending payment",
    "booking",
    "completed",
    "tip",
    "discarded",
    "dashboard correction",
    "dashboard refund",
  ])(
    "links only a pending meal refund of a separate payment on the settled bill: %s",
    async (scenario) => {
      const order = await seedWorkingOrder(
        db,
        scenario === "unsettled" ? {} : { status: "settled", settledAt: AT },
      );
      const [original] = await db.select().from(sales).where(eq(sales.id, originalSaleId));
      const [receipt] = await db
        .insert(sales)
        .values({ ...original!, id: randomUUID(), invoiceNumber: 3, workingOrderId: order.id })
        .returning();
      const saleId = receipt!.id;
      if (scenario === "reopened" || scenario === "closed again") {
        const [row] = await db
          .insert(billReopenings)
          .values({
            workingOrderId: order.id,
            reopenedAt: AT,
            reopenedBy: refunder,
            authorizedBy: refunder,
            statusBefore: "settled",
            settledAtBefore: AT,
            reopenedVersionId: saleId,
          })
          .returning();
        if (scenario === "closed again")
          await db
            .update(billReopenings)
            .set({ closedAt: AT, closedBy: refunder, closedHow: "unchanged" })
            .where(eq(billReopenings.id, row!.id));
      }
      const method = scenario === "card" ? "card" : "cash";
      const [payment] = await db
        .insert(billPayments)
        .values({
          workingOrderId:
            scenario === "another bill"
              ? (await seedWorkingOrder(db, { status: "settled", settledAt: AT })).id
              : order.id,
          submissionId: randomUUID(),
          fingerprint: "extra",
          kind: "contribution",
          method,
          applied: 385,
          held: scenario === "held" ? 1 : 0,
          tendered: method === "cash" ? 400 : null,
          state: scenario === "pending payment" ? "pending" : "received",
          receivedAt: scenario === "pending payment" ? null : AT,
          source: "device",
          deviceId,
          requestedBy: refunder,
          bookingId: scenario === "booking" ? "a booking" : null,
        })
        .returning();
      const billPaymentId = payment!.id;
      if (scenario === "receipt")
        await db
          .insert(tenders)
          .values({ saleId, billPaymentId, method: "cash", amount: 385, settledAt: AT });
      if (scenario === "advance" || scenario === "booking")
        await db
          .insert(billAdvances)
          .values({ workingOrderId: order.id, billPaymentId, advanceSaleId: originalSaleId });
      const [correction] = await open({
        originalSaleId: saleId,
        gross: 385,
        ...(scenario === "dashboard correction" ? { source: "dashboard", deviceId: null } : {}),
      });
      if (scenario === "discarded")
        await db
          .update(invoiceCorrections)
          .set({ state: "discarded", endedBy: refunder, endedAt: AT })
          .where(eq(invoiceCorrections.id, correction!.id));
      const reserve = async () => {
        const [row] = await db
          .insert(refunds)
          .values({
            billPaymentId,
            submissionId: randomUUID(),
            fingerprint: "later payment",
            method: method === "card" ? "card" : "cash",
            manual: method === "card",
            appliedAmount: 385,
            tipAmount: scenario === "tip" ? 1 : 0,
            reason: "Wrong dish",
            requestedBy: refunder,
            authorizedBy: refunder,
            nodeId,
            source: scenario === "dashboard refund" ? "dashboard" : "device",
            deviceId: scenario === "dashboard refund" ? null : deviceId,
            state: scenario === "completed" ? "completed" : "pending",
            completedAt: scenario === "completed" ? AT : null,
          })
          .returning();
        return row!.id;
      };
      const id = await reserve();
      const attach = (refundId: string) => link(correction!.id, { tenderRefundId: refundId });
      if (["cash", "card", "closed again"].includes(scenario)) {
        expect(await attach(id)).toMatchObject([{ tenderRefundId: id }]);
        const second = await reserve();
        expect(await attach(second)).toMatchObject([{ tenderRefundId: second }]);
      } else {
        const error = await captureError(() => attach(id));
        expect(triggerRaised(error, "an invoice correction refund must name a sale refund")).toBe(
          true,
        );
      }
    },
  );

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
