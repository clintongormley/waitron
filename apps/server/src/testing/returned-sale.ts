import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import {
  invoiceSeries,
  returnedSaleBills,
  saleSettlements,
  sales,
  tenders,
  type Transaction,
} from "@waitron/db";

/**
 * What an old box returning its records (`receiveReturnedOriginals`) brings for a bill it sold by
 * card whose refund is still pending: {@link seedReturnedSale}'s settled sale with a card tender;
 * the card charge, linked to the bill and the sale and to no part payment; and the pending refund.
 * Returns the sale's id.
 */
export async function seedReturnedCardSale(
  tx: Transaction,
  args: {
    billId: string;
    nodeId: string;
    templateSaleId: string;
    deviceId: string;
    personId: string;
    /** The sale's issue time and offset, when not the template's. */
    issuedAt?: string;
    issuedOffsetMinutes?: number;
  },
): Promise<string> {
  const at = "2026-10-16T12:00:00.000Z";
  const saleId = await seedReturnedSale(tx, { ...args, method: "card" });
  const [tender] = await tx
    .select({ id: tenders.id, amount: tenders.amount })
    .from(tenders)
    .where(eq(tenders.saleId, saleId));
  const ref = `returned-${args.billId}`;
  await tx.execute(sql`insert into payments (id, working_order_id, source, device_id, node_id,
    sale_id, provider, payment_ref, amount, state, settled_at, created_at, updated_at)
    values (${randomUUID()}, ${args.billId}, 'device', ${args.deviceId}, ${args.nodeId}, ${saleId},
    'recorded-provider', ${ref}, ${tender!.amount}, 'captured', ${at}, ${at}, ${at})`);
  await tx.execute(sql`insert into refunds (id, sale_id, tender_id, submission_id, fingerprint,
    applied_amount, reason, authorized_by, requested_by, source, device_id, node_id, method,
    provider, provider_payment_ref, state, created_at)
    values (${randomUUID()}, ${saleId}, ${tender!.id}, ${randomUUID()}, 'returned refund',
    ${tender!.amount}, 'Returned refund', ${args.personId}, ${args.personId}, 'device',
    ${args.deviceId}, ${args.nodeId}, 'card', 'recorded-provider', ${ref}, 'pending', ${at})`);
  return saleId;
}

/**
 * What an old box returning its records brings for a bill it sold: its sale, invoice 1 of a series
 * `OLD-<billId>` of its own, with no `working_order_id`, copying `templateSaleId`'s figures with
 * `total`, `issuedAt`, `issuedOffsetMinutes` and `vatBreakdown` in place of the template's when given; the sale's
 * bill recorded in `returned_sale_bills` unless `linked` is false; and a tender by `method` (cash
 * unless given) and the sale's settlement unless `settled` is false. Returns the sale's id.
 */
export async function seedReturnedSale(
  tx: Transaction,
  args: {
    billId: string;
    nodeId: string;
    templateSaleId: string;
    total?: number;
    issuedAt?: string;
    issuedOffsetMinutes?: number;
    settled?: boolean;
    linked?: boolean;
    method?: "cash" | "card" | "deferred";
    vatBreakdown?: { rate: string; base: string; tax: string }[];
  },
): Promise<string> {
  const at = "2026-10-16T12:00:00.000Z";
  const [template] = await tx.select().from(sales).where(eq(sales.id, args.templateSaleId));
  const [series] = await tx
    .insert(invoiceSeries)
    .values({ nodeId: args.nodeId, code: `OLD-${args.billId}` })
    .returning({ id: invoiceSeries.id });
  const saleId = randomUUID();
  const total = args.total ?? template!.total;
  await tx.insert(sales).values({
    ...template!,
    id: saleId,
    seriesId: series!.id,
    nodeId: args.nodeId,
    invoiceNumber: 1,
    workingOrderId: null,
    total,
    issuedAt: args.issuedAt ?? template!.issuedAt,
    issuedOffsetMinutes: args.issuedOffsetMinutes ?? template!.issuedOffsetMinutes,
    vatBreakdown: args.vatBreakdown ?? template!.vatBreakdown,
  });
  if (args.linked !== false)
    await tx.insert(returnedSaleBills).values({ saleId, workingOrderId: args.billId });
  if (args.settled !== false) {
    await tx.execute(sql`insert into tenders (id, sale_id, method, amount, settled_at)
      values (${randomUUID()}, ${saleId}, ${args.method ?? "cash"}, ${total}, ${at})`);
    await tx.insert(saleSettlements).values({ saleId, settledAt: at });
  }
  return saleId;
}
