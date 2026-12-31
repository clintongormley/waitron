import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { saleSettlements, refunds, tenders } from "@waitron/db";
import type { Database } from "@waitron/db";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { addDecimal, decimal, stringToCents } from "@waitron/shared";
import { seedSale, seedTender } from "./fixtures.js";
import type { SeededVenue } from "./fixtures.js";

export async function seedRefundableSale(
  db: Database,
  venue: SeededVenue,
  input: {
    method: "cash" | "card" | "other";
    applied: string;
    tip: string;
    at: string;
    invoiceNumber: number;
    billPaymentId?: string;
    /** The bill whose sale this is, issued by the close of day. */
    closedOrderId?: string;
    vatRate?: string;
    base?: string;
    receipt?: Parameters<typeof seedSale>[2]["receipt"];
  },
) {
  const saleId = await seedSale(db, venue, {
    invoiceNumber: input.invoiceNumber,
    ...(input.receipt && { receipt: input.receipt }),
    ...(input.closedOrderId && {
      source: "business_day_close",
      workingOrderId: input.closedOrderId,
    }),
    issuedAt: input.at,
    total: input.applied,
    lines: [{ vatRate: input.vatRate ?? "0.00", lineTotal: input.base ?? input.applied }],
  });
  await seedTender(
    db,
    { saleId },
    {
      method: input.method,
      amount: addDecimal(decimal(input.applied), decimal(input.tip)),
      tipAmount: input.tip,
      settledAt: input.at,
      billPaymentId: input.billPaymentId,
    },
  );
  await db.insert(saleSettlements).values({ saleId, settledAt: input.at });
  const [tender] = await db.select().from(tenders).where(eq(tenders.saleId, saleId));
  return { saleId, tenderId: tender!.id, method: input.method, venue };
}

const REFUND_OPERATOR = "cccccccc-0000-4000-8000-000000000010";
const REFUND_AUTHORIZER = "cccccccc-0000-4000-8000-000000000011";

export async function seedTenderRefund(
  db: Database,
  target: Awaited<ReturnType<typeof seedRefundableSale>>,
  input: {
    applied: string;
    tip: string;
    state: "pending" | "completed" | "failed";
    createdAt: string;
    at: string | null;
    keptTip?: string;
    payout?: "cash" | "card" | "outside_waitron";
    origin?: SeededVenue;
    source?: "device" | "demo_seed";
    fingerprint?: string;
  },
) {
  const origin = input.origin ?? target.venue;
  const method = input.payout ?? (target.method === "other" ? "outside_waitron" : target.method);
  const [row] = await db
    .insert(refunds)
    .values({
      saleId: target.saleId,
      tenderId: target.tenderId,
      submissionId: randomUUID(),
      fingerprint: input.fingerprint ?? "reporting-fixture",
      reason: "Money returned after the invoice",
      requestedBy: await seedPerson(db, { id: REFUND_OPERATOR, displayName: "Refund operator" }),
      authorizedBy: await seedPerson(db, {
        id: REFUND_AUTHORIZER,
        displayName: "Refund authorizer",
      }),
      appliedAmount: stringToCents(input.applied),
      tipAmount: stringToCents(input.tip),
      keptTipAmount: stringToCents(input.keptTip ?? "0.00"),
      method,
      manual: method === "card",
      source: input.source ?? "device",
      deviceId: input.source === "demo_seed" ? null : origin.deviceId,
      nodeId: origin.nodeId,
      state: input.state,
      createdAt: input.createdAt,
      completedAt: input.state === "completed" ? input.at : null,
      failedAt: input.state === "failed" ? input.at : null,
    })
    .returning({ id: refunds.id });
  return row!.id;
}
