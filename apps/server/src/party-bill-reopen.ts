import { eq, inArray, sql } from "drizzle-orm";
import { formatInvoiceNumber } from "@waitron/core";
import {
  billReopenings,
  invoiceSeries,
  readVenueClock,
  sales,
  type Transaction,
} from "@waitron/db";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { AppError, earlierBusinessDayCheck } from "@waitron/shared";
import { ChangeNotWorkedOut, changeSinceLastClose } from "./bill-reopen-change.js";
import type { Logger } from "./logger.js";
import { newestDocumentOf } from "./receipt-version.js";
import type { TradingContext } from "./trading-context.js";
import { withWriteUndone } from "./undone-write.js";

export interface PartyBillReopen {
  /** The bill was reopened and has not closed again. */
  reopened: boolean;
  /** Closing the reopened bill now would file a change; false on a bill not reopened. */
  changedSinceLastClose: boolean;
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

/**
 * {@link PartyBillReopen} of each of `billIds`. Whether a reopened bill changed is what
 * {@link changeSinceLastClose} answers, worked out in a savepoint rolled back, as it writes the
 * bill's discounts into its lines; a bill it refuses, or cannot work out, reads as changed.
 */
export async function readPartyBillReopen(
  tx: Transaction,
  deps: { clock: TrustedClock; backend: FiscalBackend },
  cfg: TradingContext,
  log: Logger,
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
    .where(inArray(billReopenings.workingOrderId, [...billIds]))
    .orderBy(sql`${billReopenings}.rowid`);
  const own = await tx
    .select({ id: sales.id, billId: sales.workingOrderId, issuedAt: sales.issuedAt })
    .from(sales)
    .where(inArray(sales.workingOrderId, [...billIds]));
  const versions = new Map<string, { target: string; newest: string }>();
  for (const sale of own) versions.set(sale.billId!, await newestDocumentOf(tx, sale.id));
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
          })
          .from(sales)
          .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
          .where(
            inArray(
              sales.id,
              [...versions.values()].map(({ newest }) => newest),
            ),
          );
  const earlier =
    own.length === 0
      ? null
      : earlierBusinessDayCheck(await readVenueClock(tx), deps.clock.now().instant);

  const answers = new Map<string, PartyBillReopen>();
  for (const billId of billIds) {
    const reopened = reopenings.some((row) => row.billId === billId && row.closedAt === null);
    const sale = own.find((row) => row.billId === billId);
    const version = versions.get(billId);
    const newest = documents.find((doc) => doc.id === version?.newest);
    answers.set(billId, {
      reopened,
      changedSinceLastClose: reopened && (await changed(tx, deps, cfg, log, billId)),
      ...(newest === undefined
        ? {}
        : {
            closedReceipt: {
              number: formatInvoiceNumber(newest.code, newest.number),
              at: newest.issuedAt,
              how: howSent(newest, lastSendingClose(reopenings, billId)),
              corrected: newest.id !== version!.target,
            },
          }),
      reopenNeedsRectify: sale !== undefined && earlier!(sale.issuedAt),
    });
  }
  return answers;
}

type Reopening = Pick<
  typeof billReopenings.$inferSelect,
  "closedAt" | "closedHow" | "correctiveSaleId"
> & { billId: string };

/** The latest close of bill `billId` among `reopenings`, in the order this box wrote them, that sent
 * the guest something: a close with no changes sends nothing. */
function lastSendingClose(reopenings: readonly Reopening[], billId: string): Reopening | undefined {
  return reopenings
    .filter(
      (row) => row.billId === billId && row.closedAt !== null && row.closedHow !== "unchanged",
    )
    .at(-1);
}

/** How `newest`, the newest document filed for a bill, last reached the guest: as `close` sent it
 * when that close filed nothing or filed `newest`; otherwise as it was issued. */
function howSent(
  newest: { id: string; source: string },
  close: Reopening | undefined,
): "printed" | "emailed" | "filed" {
  const closedHow =
    close !== undefined && (close.correctiveSaleId === null || close.correctiveSaleId === newest.id)
      ? close.closedHow
      : null;
  if (closedHow === "emailed") return "emailed";
  if (closedHow === "day_close" || newest.source === "business_day_close") return "filed";
  return "printed";
}

async function changed(
  tx: Transaction,
  deps: { clock: TrustedClock; backend: FiscalBackend },
  cfg: TradingContext,
  log: Logger,
  billId: string,
): Promise<boolean> {
  try {
    return (await withWriteUndone(tx, () => changeSinceLastClose(tx, deps, cfg, billId))).changed;
  } catch (error) {
    if (!(error instanceof AppError) && !(error instanceof ChangeNotWorkedOut)) throw error;
    log("warn", "bill.change_unread", {
      billId,
      errorCode: error instanceof AppError ? error.code : "change_not_worked_out",
    });
    return true;
  }
}
