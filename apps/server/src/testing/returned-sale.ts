import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import {
  invoiceSeries,
  returnedSaleBills,
  saleSettlements,
  sales,
  type Transaction,
} from "@waitron/db";

/**
 * What an old box returning its records (`receiveReturnedOriginals`) brings for a bill it sold by
 * card whose refund is still pending: its sale, on a series of its own with no `working_order_id`,
 * its bill recorded in `returned_sale_bills`; the sale's card tender and its settlement; the card
 * charge, linked to the bill and the sale and to no part payment; and the pending refund. The sale
 * copies `templateSaleId`'s figures. Returns the sale's id.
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
  const [template] = await tx.select().from(sales).where(eq(sales.id, args.templateSaleId));
  const [series] = await tx
    .insert(invoiceSeries)
    .values({ nodeId: args.nodeId, code: `OLD-${args.billId}` })
    .returning({ id: invoiceSeries.id });
  const saleId = randomUUID();
  const tenderId = randomUUID();
  const ref = `returned-${args.billId}`;
  await tx.insert(sales).values({
    ...template!,
    id: saleId,
    seriesId: series!.id,
    nodeId: args.nodeId,
    invoiceNumber: 1,
    workingOrderId: null,
    issuedAt: args.issuedAt ?? template!.issuedAt,
    issuedOffsetMinutes: args.issuedOffsetMinutes ?? template!.issuedOffsetMinutes,
  });
  await tx.insert(returnedSaleBills).values({ saleId, workingOrderId: args.billId });
  await tx.execute(sql`insert into tenders (id, sale_id, method, amount, settled_at)
    values (${tenderId}, ${saleId}, 'card', ${template!.total}, ${at})`);
  await tx.insert(saleSettlements).values({ saleId, settledAt: at });
  await tx.execute(sql`insert into payments (id, working_order_id, source, device_id, node_id,
    sale_id, provider, payment_ref, amount, state, settled_at, created_at, updated_at)
    values (${randomUUID()}, ${args.billId}, 'device', ${args.deviceId}, ${args.nodeId}, ${saleId},
    'recorded-provider', ${ref}, ${template!.total}, 'captured', ${at}, ${at}, ${at})`);
  await tx.execute(sql`insert into refunds (id, sale_id, tender_id, submission_id, fingerprint,
    applied_amount, reason, authorized_by, requested_by, source, device_id, node_id, method,
    provider, provider_payment_ref, state, created_at)
    values (${randomUUID()}, ${saleId}, ${tenderId}, ${randomUUID()}, 'returned refund',
    ${template!.total}, 'Returned refund', ${args.personId}, ${args.personId}, 'device',
    ${args.deviceId}, ${args.nodeId}, 'card', 'recorded-provider', ${ref}, 'pending', ${at})`);
  return saleId;
}

/**
 * What an old box returning its records brings for a bill it sold: its sale, on a series of its own
 * with no `working_order_id`, copying `templateSaleId`'s figures with `total` in place of the
 * template's when given; the sale's bill recorded in `returned_sale_bills` unless `linked` is
 * false; and a cash tender and the sale's settlement unless `settled` is false. Returns the sale's
 * id.
 */
export async function seedReturnedSale(
  tx: Transaction,
  args: {
    billId: string;
    nodeId: string;
    templateSaleId: string;
    total?: number;
    settled?: boolean;
    linked?: boolean;
  },
): Promise<string> {
  const at = "2026-10-16T12:00:00.000Z";
  const [template] = await tx.select().from(sales).where(eq(sales.id, args.templateSaleId));
  const [series] = await tx
    .insert(invoiceSeries)
    .values({ nodeId: args.nodeId, code: `OLD-${randomUUID()}` })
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
  });
  if (args.linked !== false)
    await tx.insert(returnedSaleBills).values({ saleId, workingOrderId: args.billId });
  if (args.settled !== false) {
    await tx.execute(sql`insert into tenders (id, sale_id, method, amount, settled_at)
      values (${randomUUID()}, ${saleId}, 'cash', ${total}, ${at})`);
    await tx.insert(saleSettlements).values({ saleId, settledAt: at });
  }
  return saleId;
}
