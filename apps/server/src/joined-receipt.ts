import { readKitchenLanguage } from "./kitchen-language.js";
import { and, desc, eq, gt, isNull, lte, sql } from "drizzle-orm";
import { printJobs, type Transaction } from "@waitron/db";
import {
  enqueuePrintJob,
  PRINT_JOB_MOVED,
  PRINT_RETRY_MAX_WAIT_MS,
  type EscSetting,
} from "@waitron/printing";
import { formatOrderNumberSlip, type CollectionBag } from "./order-number-slip.js";
import type { PrintJobDocument } from "./print-job-document.js";

export function collectionInput(value: unknown) {
  const saved = value as PrintJobDocument | null;
  return saved?.version === 1 &&
    saved.builder === "collection_ticket" &&
    Number.isInteger(saved.input?.orderNumber) &&
    typeof saved.input.language === "string"
    ? saved.input
    : undefined;
}

export function withCollectionNumber(document: unknown, printer: EscSetting, receipt: Uint8Array) {
  const input = collectionInput(document);
  return input === undefined
    ? receipt
    : Buffer.concat([formatOrderNumberSlip(input, printer, "partial"), receipt]);
}

// Until the receipt arrives, the job ID identifies the sale without marking the slip as its original.
function waitingSlip(saleId: string) {
  return and(
    eq(printJobs.id, saleId),
    eq(printJobs.printoutKind, "collection_ticket"),
    eq(printJobs.status, "queued"),
    eq(printJobs.attempts, 0),
    isNull(printJobs.claimedAt),
    isNull(printJobs.saleId),
  );
}

export async function releaseCollectionNumber(tx: Transaction, saleId: string) {
  await tx.update(printJobs).set({ nextAttemptAt: null }).where(waitingSlip(saleId));
}

export async function joinCollectionNumber(
  tx: Transaction,
  saleId: string,
  printer: EscSetting & { id: string },
  receipt: Uint8Array,
  language: string | undefined,
) {
  const now = Date.now();
  const waiting = and(
    waitingSlip(saleId),
    eq(printJobs.printerId, printer.id),
    gt(printJobs.nextAttemptAt, new Date(now).toISOString()),
    lte(printJobs.nextAttemptAt, new Date(now + PRINT_RETRY_MAX_WAIT_MS).toISOString()),
  );
  const [job] = await tx
    .select({ document: printJobs.reprintDocument })
    .from(printJobs)
    .where(waiting);
  if (!job || !collectionInput(job.document)) return;
  const [joined] = await tx
    .update(printJobs)
    .set({
      payload: withCollectionNumber(job.document, printer, receipt),
      printoutKind: null,
      saleId,
      receiptCopy: false,
      pageLanguage: language ?? null,
      nextAttemptAt: null,
    })
    .where(waiting)
    .returning({ jobId: printJobs.id });
  return joined;
}

/** The order number saved with the sale's newest original, for the original that replaces it. */
export async function numberOnLastOriginal(tx: Transaction, saleId: string) {
  const [last] = await tx
    .select({ document: printJobs.reprintDocument })
    .from(printJobs)
    .where(and(eq(printJobs.saleId, saleId), eq(printJobs.receiptCopy, false)))
    .orderBy(desc(sql`${printJobs}.rowid`))
    .limit(1);
  return last?.document;
}

/** With `exceptMoved`, a print `endMovedPrintJob` ended does not count. */
export async function hasOriginalReceiptJob(
  tx: Transaction,
  saleId: string,
  exceptMoved = false,
): Promise<boolean> {
  const counted = exceptMoved ? sql`${printJobs.lastError} is not ${PRINT_JOB_MOVED}` : undefined;
  const [original] = await tx
    .select({ id: printJobs.id })
    .from(printJobs)
    .where(and(eq(printJobs.saleId, saleId), eq(printJobs.receiptCopy, false), counted))
    .limit(1);
  return original !== undefined;
}

export async function queueCollectionNumber(
  tx: Transaction,
  printer: EscSetting & { id: string },
  orderNumber: number,
  joinSale?: string,
  bag?: CollectionBag,
  bagOrderId?: string,
) {
  const language = bag?.language ?? (await readKitchenLanguage(tx));
  const input = { orderNumber, language, ...(bag && { bag }) };
  const reprintDocument: PrintJobDocument = { version: 1, builder: "collection_ticket", input };
  const bytes = formatOrderNumberSlip(input, printer);
  if (joinSale !== undefined) {
    const [existing] = await tx
      .select({ id: printJobs.id })
      .from(printJobs)
      .where(eq(printJobs.id, joinSale));
    if (existing) return;
    if (await hasOriginalReceiptJob(tx, joinSale)) joinSale = undefined;
  }
  await enqueuePrintJob(tx, printer.id, bytes, "collection_ticket", {
    reprintDocument,
    whileSwitchedOff: bag !== undefined,
    id: bagOrderId ?? joinSale,
    nextAttemptAt:
      joinSale === undefined
        ? undefined
        : new Date(Date.now() + PRINT_RETRY_MAX_WAIT_MS).toISOString(),
  });
}
