import type { Hono } from "hono";
import { and, eq, inArray, or } from "drizzle-orm";
import { previewReissue, recordReissue } from "@waitron/core";
import {
  invoiceDeliveries,
  outgoingMail,
  printJobs,
  readLiveSeriesIdTx,
  saleReissues,
  sales,
  withTransaction,
  type StagedInvoiceDelivery,
  type Transaction,
} from "@waitron/db";
import { prepareIssueClock } from "@waitron/fiscal";
import { createErrorBoundary, readRawJsonBody } from "@waitron/server-kit";
import { saleId as brandSaleId, seriesId as brandSeriesId, type SaleId } from "@waitron/shared";
import { releaseCollectionNumber } from "./joined-receipt.js";
import { asObject } from "./bill-payments-api.js";
import {
  closeReopenedBillsFirst,
  refuseClosingFirst,
  refuseUnsendableFirstClose,
} from "./bill-reopen-close.js";
import { refuseUnansweredCopiedBill } from "./copied-bill-mark.js";
import { reissueCreditRequestKey, reissueRequestKey } from "./corrective-delivery.js";
import { resolveTransactionScope } from "./find-bill-transactions.js";
import { readInvoicePrinterChoices } from "./document-printer-offers.js";
import { checkedInvoiceChoiceDelivery } from "./invoice-choice-delivery.js";
import {
  endQueuedEmails,
  recordUnsentInvoiceDelivery,
  reserveInvoiceDelivery,
} from "./invoice-delivery.js";
import {
  invoiceDeliveryAttemptColumns,
  invoiceDeliveryMailJoin,
  rowAttempt,
  type InvoiceDeliveryAttempt,
} from "./invoice-delivery-status.js";
import { checkedInvoiceRecipient } from "./invoice-selection.js";
import type { Logger } from "./logger.js";
import { optionalDocument } from "./optional-document.js";
import { deviceMayPrintReceipts, enqueueOriginalReceipt } from "./receipt-print.js";
import { requestCfg } from "./request-config.js";
import { filedOrCurrentOperationDescription } from "./sale-operation-description.js";
import { readInvoiceNumbers } from "./stored-order-lines.js";
import { pathId } from "./tender-refund-api.js";
import { STATUS } from "./till-api-errors.js";
import { recheckFireSession } from "./till-order-commands.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { requireSession } from "./till-session.js";
import { requireEconomicWrite } from "./trading-admission.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { saleDepsOf } from "./working-order-context.js";
import { checkZones } from "./zone-access.js";
import "./errors.js";

export interface FullInvoiceReissueAnswer {
  invoiceSaleId: string;
  invoiceNumber: string;
  creditSaleId: string;
  creditNumber: string;
  /** How the full invoice went; null when nothing was queued. */
  delivery: InvoiceDeliveryAttempt | null;
}

type Session = Awaited<ReturnType<typeof requireSession>>;

/** Make it a full invoice: its preview, which files nothing, and its write. */
export function mountFullInvoiceReissueApi(app: Hono, deps: TillApiDeps, log: Logger): void {
  const run = createErrorBoundary(
    {
      ...STATUS,
      "sale.not_found": 404,
      "sale.reissue_not_admitted": 409,
      "fiscal.credit_not_admitted": 409,
      "invoice.recipient_invalid": 400,
      "fiscal.taxpayer_domicile_missing": 409,
    },
    "full_invoice.failed",
  );

  /** The clock first, so a box waiting for its time reads no sale; then the session, read again
   * inside this transaction; then the receipt's orders, which it answers; then, writing nothing,
   * what would stop a reopened bill closing first ({@link refuseClosingFirst}). The receipt itself is
   * judged after: the write's close can change what it stands at. */
  async function admit(tx: Transaction, session: Session, id: SaleId) {
    await deps.backend.refuseUntilRecordable(tx, deps.clock.now());
    const current = await recheckFireSession(tx, session);
    const { workingOrderIds } = await resolveTransactionScope(tx, id);
    await refuseUnansweredCopiedBill(tx, workingOrderIds);
    await checkZones(
      tx,
      current,
      workingOrderIds.map((orderId) => ({ orderId })),
    );
    await refuseClosingFirst(tx, workingOrderIds, session.personId);
    return workingOrderIds;
  }

  app.post("/api/transactions/:saleId/full-invoice/preview", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const id = brandSaleId(pathId(c.req.param("saleId"), "sale"));
      const result = await withTransaction(deps.db, async (tx) => {
        const workingOrderIds = await admit(tx, session, id);
        const { standing } = await previewReissue(tx, deps.backend, id);
        // The write refuses the same when it closes the bill first.
        await refuseUnsendableFirstClose(
          tx,
          saleDepsOf(deps, log),
          requestCfg(deps.cfg, session),
          workingOrderIds,
        );
        return {
          number: standing.number,
          total: standing.total,
          lines: standing.lines,
          operationDay: standing.operationDay,
        };
      });
      return c.json(result);
    }),
  );

  app.post("/api/transactions/:saleId/full-invoice", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const cfg = requestCfg(deps.cfg, session);
      const id = brandSaleId(pathId(c.req.param("saleId"), "sale"));
      const body = asObject(await readRawJsonBody<unknown>(c));
      const result = await withTransaction(deps.db, async (tx) => {
        const workingOrderIds = await admit(tx, session, id);
        await requireEconomicWrite(tx, cfg, deps.admission);
        const { address, ...counterparty } = checkedInvoiceRecipient(deps.backend, body.recipient);
        const delivery = await checkedInvoiceChoiceDelivery(tx, {
          delivery: body.delivery,
          invoiceType: "F1",
          source: { kind: "sale", saleId: id },
          context: {
            personId: session.personId,
            emailAvailable: (await deps.invoiceEmailAvailable?.(tx)) === true,
          },
          printers: async () =>
            (await readInvoicePrinterChoices(tx, cfg.origin)).filter(({ kind }) => kind === "a4"),
        });
        // The credit then credits the receipt as the close leaves it standing.
        await closeReopenedBillsFirst(
          tx,
          saleDepsOf(deps, log),
          cfg,
          workingOrderIds,
          session.personId,
        );
        const clock = await prepareIssueClock(tx, cfg, deps.clock);
        const [receipt] = await tx
          .select({ locale: sales.locale, invoiceLocales: sales.invoiceLocales })
          .from(sales)
          .where(eq(sales.id, id));
        const { creditSaleId, invoiceSaleId } = await recordReissue(tx, deps.backend, {
          origin: cfg.origin,
          nodeId: cfg.nodeId,
          receiptSaleId: id,
          receiptSeriesId: brandSeriesId(await readLiveSeriesIdTx(tx, cfg.nodeId, "standard")),
          fullSeriesId: brandSeriesId(await readLiveSeriesIdTx(tx, cfg.nodeId, "full")),
          counterparty,
          recipientAddress: address,
          operatorId: session.personId,
          clock,
          // resolveTransactionScope refused a sale that does not exist.
          locale: receipt!.locale,
          invoiceLocales: receipt!.invoiceLocales,
          operationDescription: await filedOrCurrentOperationDescription(tx, deps.backend, cfg, id),
        });
        await endReplacedEmails(tx, invoiceSaleId);
        await optionalDocument(tx, "releaseCollectionNumber", id, () =>
          releaseCollectionNumber(tx, id),
        );
        const sent = await deliver(tx, deps, cfg, session.personId, {
          creditSaleId,
          invoiceSaleId,
          delivery,
        });
        const numbers = await readInvoiceNumbers(tx, [invoiceSaleId, creditSaleId]);
        return {
          invoiceSaleId,
          invoiceNumber: numbers.get(invoiceSaleId)!,
          creditSaleId,
          creditNumber: numbers.get(creditSaleId)!,
          delivery: sent,
        } satisfies FullInvoiceReissueAnswer;
      });
      return c.json(result);
    }),
  );
}

/** Ends each email nothing has claimed of the receipt full invoice `invoiceSaleId` was made from, and
 * of a replacement of that receipt, which the full invoice's credit cancels with it. */
async function endReplacedEmails(tx: Transaction, invoiceSaleId: SaleId): Promise<void> {
  const replaced = tx
    .select({ id: sales.id })
    .from(saleReissues)
    .innerJoin(
      sales,
      or(
        eq(sales.id, saleReissues.originalSaleId),
        and(
          eq(sales.correctsSaleId, saleReissues.originalSaleId),
          eq(sales.replacesOriginal, true),
        ),
      ),
    )
    .where(eq(saleReissues.invoiceSaleId, invoiceSaleId));
  await endQueuedEmails(tx, inArray(invoiceDeliveries.saleId, replaced));
}

/**
 * Sends the full invoice the way chosen, under its `reissueRequestKey`: on receipt
 * paper, the full invoice then the credit at the device's receipt printer; on A4, the full invoice
 * to the chosen A4 printer and the credit at the device's receipt printer; by email, the full invoice
 * then the credit, under `reissueCreditRequestKey`, to the same address. Receipt paper prints only
 * where the device's profile may print receipts. Either document that queued nothing, whatever the
 * reason, is recorded as sent no way, so it shows as undelivered. Answers the full invoice's
 * attempt, null when it queued nothing.
 */
async function deliver(
  tx: Transaction,
  deps: Pick<TillApiDeps, "backend">,
  cfg: DeviceRequestConfig,
  personId: string,
  written: { creditSaleId: SaleId; invoiceSaleId: SaleId; delivery: StagedInvoiceDelivery | null },
): Promise<InvoiceDeliveryAttempt | null> {
  const { creditSaleId, invoiceSaleId, delivery } = written;
  const requestKey = reissueRequestKey(invoiceSaleId);
  const printOriginal = async (saleId: SaleId, enrol?: { personId: string; requestKey: string }) =>
    enqueueOriginalReceipt(
      tx,
      cfg,
      await readTransactionReceipt(deps.backend, tx, cfg, saleId),
      saleId,
      enrol,
    );
  let mayPrintRead: boolean | undefined;
  const mayPrint = async () =>
    (mayPrintRead ??= await deviceMayPrintReceipts(tx, cfg.origin.deviceId));
  const sent = await optionalDocument(tx, "deliverReissue", invoiceSaleId, async () => {
    if (delivery === null) return null;
    if (delivery.medium === "receipt") {
      if (await mayPrint()) await printOriginal(invoiceSaleId, { personId, requestKey });
    } else {
      await reserveInvoiceDelivery(tx, invoiceSaleId, { ...delivery, personId, requestKey });
    }
    const [row] = await tx
      .select(invoiceDeliveryAttemptColumns)
      .from(invoiceDeliveries)
      .leftJoin(printJobs, eq(printJobs.id, invoiceDeliveries.printJobId))
      .leftJoin(outgoingMail, invoiceDeliveryMailJoin)
      .where(
        and(
          eq(invoiceDeliveries.saleId, invoiceSaleId),
          eq(invoiceDeliveries.requestKey, requestKey),
        ),
      );
    return row === undefined ? null : rowAttempt(row);
  });
  const creditRequestKey = reissueCreditRequestKey(invoiceSaleId);
  // Its own savepoint, so a failure on the credit cannot undo the full invoice's delivery.
  const creditSent = await optionalDocument(tx, "deliverReissueCredit", creditSaleId, async () => {
    if (delivery === null) return false;
    if (delivery.medium === "email") {
      await reserveInvoiceDelivery(tx, creditSaleId, {
        ...delivery,
        personId,
        requestKey: creditRequestKey,
      });
      return true;
    }
    return (await mayPrint()) && typeof (await printOriginal(creditSaleId)) === "object";
  });
  // `optionalDocument` answers undefined when the send threw; it has already reported that.
  if (sent == null)
    await optionalDocument(tx, "deliverReissue", invoiceSaleId, () =>
      recordUnsentInvoiceDelivery(tx, invoiceSaleId, {
        requestKey,
        personId,
        failureCode: null,
        ...(delivery?.medium === "a4"
          ? { medium: "a4", pagePrinterId: delivery.pagePrinterId }
          : unsentWay(delivery)),
      }),
    );
  if (creditSent !== true)
    await optionalDocument(tx, "deliverReissueCredit", creditSaleId, () =>
      recordUnsentInvoiceDelivery(tx, creditSaleId, {
        requestKey: creditRequestKey,
        personId,
        failureCode: null,
        ...unsentWay(delivery),
      }),
    );
  return sent ?? null;
}

/** The email the document was to go by, or receipt paper for every other way. */
function unsentWay(delivery: StagedInvoiceDelivery | null) {
  return delivery?.medium === "email"
    ? { medium: "email" as const, recipient: delivery.recipient }
    : { medium: "receipt" as const };
}
