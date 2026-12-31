import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { formatInvoiceNumber } from "@waitron/core";
import {
  billReopenings,
  deferredClosures,
  invoiceDeliveries,
  invoiceSeries,
  printJobs,
  readVenueClock,
  sales,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import type { TrustedClock } from "@waitron/fiscal";
import {
  addDecimal,
  centsToDecimal,
  decimal,
  earlierBusinessDayCheck,
  saleId as brandSaleId,
} from "@waitron/shared";
import { money } from "./bill-allocation.js";
import { overpaidBeforeHeldSql, wholeOverpaidSql } from "./closed-bill-money.js";
import { closedMoneyCountedOnce } from "./closed-money-counted-once.js";
import { newestDocumentsOf } from "./receipt-version.js";
import { reopenedBillMoney } from "./reopened-bill-money.js";

export interface PartyBillReopen {
  /** The bill was reopened and has not closed again. */
  reopened: boolean;
  settlement?: { at: string; timeZone: string };
  deferredOwed?: string;
  /** The newest document filed for the bill: its receipt or full invoice, or the latest
   * correction of it; absent while none is filed. */
  closedReceipt?: {
    number: string;
    at: string;
    how: "printed" | "emailed" | "filed";
    corrected: boolean;
  };
  /** The bill's own receipt was issued before the current trading day, so reopening it needs
   * Issue corrective receipts. */
  reopenNeedsRectify: boolean;
}

/** {@link PartyBillReopen} of each of `billIds`. */
export async function readPartyBillReopen(
  tx: Transaction,
  clock: TrustedClock,
  billIds: readonly string[],
): Promise<Map<string, PartyBillReopen>> {
  const reopenings = await tx
    .select({
      billId: billReopenings.workingOrderId,
      closedAt: billReopenings.closedAt,
      closedHow: billReopenings.closedHow,
      correctiveSaleId: billReopenings.correctiveSaleId,
    })
    .from(billReopenings)
    .where(inArray(billReopenings.workingOrderId, [...billIds]));
  const own = await tx
    .select({
      id: sales.id,
      billId: sales.workingOrderId,
      issuedAt: sales.issuedAt,
      settledAt: workingOrders.settledAt,
      deferredOwed: sql<
        number | null
      >`case when ${deferredClosures.id} is not null then -(${overpaidBeforeHeldSql(sql`${sales.id}`, sql`${sales.workingOrderId}`)}) end`,
    })
    .from(sales)
    .innerJoin(workingOrders, eq(workingOrders.id, sales.workingOrderId))
    .leftJoin(deferredClosures, eq(deferredClosures.workingOrderId, workingOrders.id))
    .where(inArray(sales.workingOrderId, [...billIds]));
  const versions = await newestDocumentsOf(
    tx,
    own.map((sale) => brandSaleId(sale.id)),
  );
  const documents =
    versions.size === 0
      ? []
      : await tx
          .select({
            id: sales.id,
            code: invoiceSeries.code,
            number: sales.invoiceNumber,
            issuedAt: sales.issuedAt,
            source: sales.source,
            emailed: sql<boolean>`exists (select 1 from ${invoiceDeliveries} d
              where d.sale_id = ${sales.id} and d.medium = 'email'
                and d.status <> 'failed')`.mapWith(Boolean),
          })
          .from(sales)
          .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
          .where(
            inArray(
              sales.id,
              [...versions.values()].map(({ newest }) => newest),
            ),
          );
  const venue = own.length ? await readVenueClock(tx) : null;
  const earlier = venue && earlierBusinessDayCheck(venue, clock.now().instant);

  const answers = new Map<string, PartyBillReopen>();
  for (const billId of billIds) {
    const reopened = reopenings.some((row) => row.billId === billId && row.closedAt === null);
    const sale = own.find((row) => row.billId === billId);
    const version = sale === undefined ? undefined : versions.get(brandSaleId(sale.id));
    const newest = documents.find((doc) => doc.id === version?.newest);
    answers.set(billId, {
      reopened,
      ...(sale?.deferredOwed != null && { deferredOwed: money(centsToDecimal(sale.deferredOwed)) }),
      ...(sale?.settledAt &&
        (sale.deferredOwed ?? 0) <= 0 && {
          settlement: { at: sale.settledAt, timeZone: venue!.timeZone },
        }),
      ...(newest === undefined
        ? {}
        : {
            closedReceipt: {
              number: formatInvoiceNumber(newest.code, newest.number),
              at: newest.issuedAt,
              how: howSent(newest, reopenings),
              corrected: newest.id !== version!.target,
            },
          }),
      reopenNeedsRectify: sale !== undefined && earlier!(sale.issuedAt),
    });
  }
  return answers;
}

/**
 * How `newest`, the newest document filed for a bill, reached the guest: `emailed` when it has an
 * email that did not fail (one still queued or sending, or whose outcome is unknown, may have
 * reached them); else `filed` when the day close issued it, filing it itself or closing a
 * reopening with it; else `printed`.
 */
function howSent(
  newest: { id: string; source: string; emailed: boolean },
  reopenings: readonly { closedHow: string | null; correctiveSaleId: string | null }[],
): "printed" | "emailed" | "filed" {
  if (newest.emailed) return "emailed";
  const dayClosed = reopenings.some(
    (row) => row.correctiveSaleId === newest.id && row.closedHow === "day_close",
  );
  return dayClosed || newest.source === "business_day_close" ? "filed" : "printed";
}

/** `bills` with what each reopened one owes or was paid over read by {@link reopenedBillMoney} from
 * its listed total, so a refund given back through a tender counts; `reopened` names the reopened
 * bills. */
export async function withReopenedMoney<
  B extends {
    workingOrderId: string;
    total: string;
    outstanding: string;
    overpaid?: string;
    stillOwed?: string;
  },
>(tx: Transaction, bills: readonly B[], reopened: ReadonlySet<string>): Promise<B[]> {
  const read = await reopenedBillMoney(
    tx,
    [...reopened],
    new Map(bills.map((bill) => [bill.workingOrderId, decimal(bill.total)])),
  );
  return bills.map((bill) => {
    const found = read.get(bill.workingOrderId);
    if (found === undefined) return bill;
    const priced = { ...bill, outstanding: money(centsToDecimal(Math.max(found.owed, 0))) };
    if (found.returnedAdjustment !== undefined)
      priced.total = money(
        addDecimal(decimal(bill.total), centsToDecimal(found.returnedAdjustment)),
      );
    if (priced.stillOwed !== undefined) priced.stillOwed = money(centsToDecimal(found.owed));
    delete priced.overpaid;
    return found.owed < 0 ? { ...priced, overpaid: money(centsToDecimal(-found.owed)) } : priced;
  });
}

/** `bills` with what each settled one not left unpaid still owes on its sale, or was paid over it,
 * read by {@link closedMoneyCountedOnce} as Finish table reads it, so a refund given back after the bill
 * settled shows as owed. `wholeOverpaid` is only to show: all its balance says is overpaid. */
export async function withClosedBillMoney<
  B extends {
    workingOrderId: string;
    status: string;
    leftUnpaid?: boolean;
    outstanding: string;
    overpaid?: string;
  },
>(tx: Transaction, bills: readonly B[]): Promise<(B & { wholeOverpaid?: string })[]> {
  const read = await closedMoneyCountedOnce(
    tx,
    bills
      .filter((bill) => bill.status === "settled" && bill.leftUnpaid !== true)
      .map((bill) => bill.workingOrderId),
  );
  const whole = tx.all<{ id: string; cents: number }>(sql`
    select wo.id, ${wholeOverpaidSql(sql`s.id`, sql`wo.id`)} as cents
    from working_orders wo left join sales s on s.working_order_id = wo.id where wo.status = 'settled'
      and wo.id in (select value from json_each(${JSON.stringify(bills.map((b) => b.workingOrderId))}))`);
  return bills.map((bill) => {
    const { owed, most } = read.get(bill.workingOrderId) ?? { owed: 0, most: Infinity };
    const over = Math.min(whole.find(({ id }) => id === bill.workingOrderId)?.cents ?? 0, most);
    const shown = over > Math.max(0, -owed) && { wholeOverpaid: money(centsToDecimal(over)) };
    if (owed > 0) return { ...bill, ...shown, outstanding: money(centsToDecimal(owed)) };
    return { ...bill, ...shown, ...(owed < 0 && { overpaid: money(centsToDecimal(-owed)) }) };
  });
}

/**
 * Where a close sends the bill's correction when staff chose no way, read from the newest document
 * filed for it ({@link newestDocumentsOf}): to the recipient of its newest email delivery that did not fail,
 * when it has one and no `print_jobs` row names it; otherwise `emailedTo` is null. Undefined for a
 * bill with no sale.
 */
export async function readCloseDelivery(
  tx: Transaction,
  billId: string,
): Promise<{ newest: string; emailedTo: string | null } | undefined> {
  const [own] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, billId));
  if (own === undefined) return undefined;
  const newest = (await newestDocumentsOf(tx, [brandSaleId(own.id)])).get(
    brandSaleId(own.id),
  )!.newest;
  const [printed] = await tx
    .select({ id: printJobs.id })
    .from(printJobs)
    .where(eq(printJobs.saleId, newest))
    .limit(1);
  if (printed !== undefined) return { newest, emailedTo: null };
  const [emailed] = await tx
    .select({ recipient: invoiceDeliveries.recipient })
    .from(invoiceDeliveries)
    .where(
      and(
        eq(invoiceDeliveries.saleId, newest),
        eq(invoiceDeliveries.medium, "email"),
        ne(invoiceDeliveries.status, "failed"),
      ),
    )
    .orderBy(desc(sql`${invoiceDeliveries}.rowid`))
    .limit(1);
  return { newest, emailedTo: emailed?.recipient ?? null };
}
