import { and, eq } from "drizzle-orm";
import {
  correctionTargetFor,
  recordCustomerCorrection,
  recordCustomerReissue,
  recordReissue,
  requireCustomerCorrectable,
} from "@waitron/core";
import {
  invoiceDeliveries,
  outgoingMail,
  printJobs,
  readLiveSeriesIdTx,
  sales,
  type StagedInvoiceDelivery,
  type Transaction,
} from "@waitron/db";
import { prepareIssueClock, type Counterparty } from "@waitron/fiscal";
import type { AuthzInput } from "@waitron/identity";
import { AppError, seriesId as brandSeriesId, type SaleId } from "@waitron/shared";
import {
  readShownCorrectiveDelivery,
  reissueCreditRequestKey,
  reissueRequestKey,
  sendFiledCorrective,
  sendFiledInvoice,
  storedCorrectiveDelivery,
  type CorrectiveDelivery,
} from "./corrective-delivery.js";
import type {
  CustomerChangeDeps,
  CustomerChangeFiled,
  CustomerChangeIds,
} from "./customer-change.js";
import { recordUnsentInvoiceDelivery, reserveInvoiceDelivery } from "./invoice-delivery.js";
import {
  invoiceDeliveryAttemptColumns,
  invoiceDeliveryMailJoin,
  rowAttempt,
  type InvoiceDeliveryAttempt,
} from "./invoice-delivery-status.js";
import type { InvoiceRecipient } from "./invoice-selection.js";
import { releaseCollectionNumber } from "./joined-receipt.js";
import { optionalDocument } from "./optional-document.js";
import { deviceMayPrintReceipts, enqueueOriginalReceipt } from "./receipt-print.js";
import { filedOrCurrentOperationDescription } from "./sale-operation-description.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import "./errors.js";

/** Core's refusals of a details fix that a move to the customer asked for answers instead. */
const MOVES = new Set(["sale.customer_different", "sale.customer_fix_after_difference"]);

export const moves = (error: unknown) => error instanceof AppError && MOVES.has(error.code);

/** Whose name the documents and their sending carry, and what allows the filing. */
interface CustomerFiler {
  personId: string;
  authz: AuthzInput;
}

/**
 * Files `ask.recipient` on the full invoice `ids.saleId`: the same customer's details as one R4 "S"
 * (`recordCustomerCorrection`), sent the way `ask.delivery` names, else the way the give-back form
 * would show (`readShownCorrectiveDelivery`); another customer, or any change to an invoice holding a
 * correction by differences, by {@link moveToCustomer}.
 */
export async function fileCustomer(
  tx: Transaction,
  deps: CustomerChangeDeps,
  cfg: DeviceRequestConfig,
  ids: CustomerChangeIds,
  ask: { recipient: InvoiceRecipient; delivery?: CorrectiveDelivery },
  actor: CustomerFiler,
): Promise<CustomerChangeFiled> {
  const { address, ...counterparty } = ask.recipient;
  try {
    await requireCustomerCorrectable(tx, await correctionTargetFor(tx, ids.saleId), counterparty);
  } catch (error) {
    if (moves(error)) return moveToCustomer(tx, deps, cfg, ids, ask, actor);
    throw error;
  }
  const delivery = await storedCorrectiveDelivery(
    tx,
    cfg,
    ids.contactId,
    ask.delivery ?? (await readShownCorrectiveDelivery(tx, deps, cfg, ids.contactId)),
  );
  const fixed = await recordCustomerCorrection(tx, deps.backend, {
    origin: cfg.origin,
    operationDescription: await filedOrCurrentOperationDescription(
      tx,
      deps.backend,
      cfg,
      ids.saleId,
    ),
    nodeId: cfg.nodeId,
    seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, cfg.nodeId, "full_corrective")),
    correctsSaleId: ids.saleId,
    counterparty: counterparty satisfies Counterparty,
    recipientAddress: address,
    authz: actor.authz,
    clock: await prepareIssueClock(tx, cfg, deps.clock),
  });
  await sendFiledCorrective(
    tx,
    deps,
    cfg,
    { id: fixed.saleId, requestedBy: actor.personId },
    fixed.saleId,
    delivery ?? undefined,
  );
  return { correctiveSaleId: fixed.saleId, delivery };
}

/**
 * Moves the full invoice `ids.saleId` to `ask.recipient` (`recordCustomerReissue`): the credit goes
 * the way the give-back form would show (`readShownCorrectiveDelivery`); the new invoice the way
 * staff chose in `ask.delivery`, else the way the form would show for the credit when that way
 * prints, else the way the form would show with no email, since the address the original went to is the old customer's. A way marked
 * `byDefault` is no choice of staff's, as it may be the old customer's address. Each document that
 * does not go out is recorded unsent (`sendFiledInvoice`).
 */
async function moveToCustomer(
  tx: Transaction,
  deps: CustomerChangeDeps,
  cfg: DeviceRequestConfig,
  ids: CustomerChangeIds,
  ask: { recipient: InvoiceRecipient; delivery?: CorrectiveDelivery },
  actor: CustomerFiler,
): Promise<CustomerChangeFiled> {
  // Read before the move, which makes the new invoice the target these reads follow.
  const shown = await readShownCorrectiveDelivery(tx, deps, cfg, ids.contactId);
  const delivery = await storedCorrectiveDelivery(tx, cfg, ids.contactId, shown);
  const invoiceWay = await storedCorrectiveDelivery(
    tx,
    cfg,
    ids.contactId,
    (ask.delivery?.byDefault === true ? undefined : ask.delivery) ??
      (shown?.medium === "email"
        ? await readShownCorrectiveDelivery(
            tx,
            { invoiceEmailAvailable: () => Promise.resolve(false) },
            cfg,
            ids.contactId,
          )
        : shown),
  );
  const [original] = await tx
    .select({ locale: sales.locale, invoiceLocales: sales.invoiceLocales })
    .from(sales)
    .where(eq(sales.id, ids.saleId));
  const { address, ...counterparty } = ask.recipient;
  const { creditSaleId, invoiceSaleId } = await recordCustomerReissue(tx, deps.backend, {
    origin: cfg.origin,
    nodeId: cfg.nodeId,
    originalSaleId: ids.saleId,
    counterparty,
    recipientAddress: address,
    fullSeriesId: brandSeriesId(await readLiveSeriesIdTx(tx, cfg.nodeId, "full")),
    correctiveSeriesId: brandSeriesId(await readLiveSeriesIdTx(tx, cfg.nodeId, "full_corrective")),
    authz: actor.authz,
    clock: await prepareIssueClock(tx, cfg, deps.clock),
    operatorId: actor.personId,
    locale: original!.locale,
    invoiceLocales: original!.invoiceLocales,
    operationDescription: await filedOrCurrentOperationDescription(
      tx,
      deps.backend,
      cfg,
      ids.saleId,
    ),
  });
  await sendFiledCorrective(
    tx,
    deps,
    cfg,
    { id: creditSaleId, requestedBy: actor.personId },
    creditSaleId,
    delivery ?? undefined,
  );
  await sendFiledInvoice(
    tx,
    deps,
    cfg,
    {
      operation: "deliverReissue",
      requestKey: reissueRequestKey(invoiceSaleId),
      personId: actor.personId,
    },
    invoiceSaleId,
    invoiceWay ?? undefined,
  );
  return { correctiveSaleId: creditSaleId, delivery, invoiceSaleId };
}

/**
 * Makes the receipt `id` a full invoice to `ask.recipient` (`recordReissue`), releases a collection
 * number waiting for the receipt, and sends both documents ({@link deliver}).
 */
export async function makeFullInvoice(
  tx: Transaction,
  deps: Pick<CustomerChangeDeps, "backend" | "clock">,
  cfg: DeviceRequestConfig,
  id: SaleId,
  ask: { recipient: InvoiceRecipient; delivery: StagedInvoiceDelivery | null },
  personId: string,
): Promise<{
  creditSaleId: SaleId;
  invoiceSaleId: SaleId;
  sent: InvoiceDeliveryAttempt | null;
}> {
  const { address, ...counterparty } = ask.recipient;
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
    operatorId: personId,
    clock: await prepareIssueClock(tx, cfg, deps.clock),
    // The caller has read the sale.
    locale: receipt!.locale,
    invoiceLocales: receipt!.invoiceLocales,
    operationDescription: await filedOrCurrentOperationDescription(tx, deps.backend, cfg, id),
  });
  await optionalDocument(tx, "releaseCollectionNumber", id, () => releaseCollectionNumber(tx, id));
  const written = { creditSaleId, invoiceSaleId };
  const sent = await deliver(tx, deps, cfg, personId, { ...written, delivery: ask.delivery });
  return { ...written, sent };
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
  deps: Pick<CustomerChangeDeps, "backend">,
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
