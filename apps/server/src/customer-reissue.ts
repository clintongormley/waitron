import { and, eq } from "drizzle-orm";
import {
  correctionTargetFor,
  recordCustomerCorrection,
  recordCustomerReissue,
  recordReissue,
  requireCustomerCorrectable,
  type WaitingApproval,
} from "@waitron/core";
import {
  invoiceDeliveries,
  outgoingMail,
  printJobs,
  readLiveSeriesIdTx,
  sales,
  type InvoiceCorrectionDelivery,
  type StagedInvoiceDelivery,
  type Transaction,
} from "@waitron/db";
import { prepareIssueClock, type Counterparty } from "@waitron/fiscal";
import type { AuthzInput } from "@waitron/identity";
import { AppError, seriesId as brandSeriesId, type SaleId } from "@waitron/shared";
import {
  readEmailNow,
  readShownCorrectiveDelivery,
  correctiveRequestKey,
  reissueCreditRequestKey,
  reissueRequestKey,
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
import { isDeviceConfig, type SaleOriginConfig } from "./trading-context.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { printOnDepartmentReceiptPrinter } from "./venue-print.js";
import "./errors.js";

/** Core's refusals of a details fix that a move to the customer asked for answers instead. */
const MOVES = new Set(["sale.customer_different", "sale.customer_fix_after_difference"]);

export const moves = (error: unknown) => error instanceof AppError && MOVES.has(error.code);

/** What the authority holds of the invoice `saleId`; a change keeps one it holds nothing of. */
export async function heldOf(
  tx: Transaction,
  deps: Pick<CustomerChangeDeps, "backend">,
  cfg: SaleOriginConfig,
  saleId: SaleId,
) {
  return deps.backend.authorityHolds?.(tx, await correctionTargetFor(tx, saleId), cfg.nodeId);
}

interface CustomerFiler {
  personId: string;
  authz: AuthzInput | WaitingApproval;
}

/** `credit` is the credit's way, in place of the one worked out for it; `requestKey` that of the
 * document the customer keeps, in place of its own. */
interface CustomerAsk {
  recipient: InvoiceRecipient;
  delivery?: CorrectiveDelivery;
  credit?: CorrectiveDelivery;
  requestKey?: string;
  /** The document the customer keeps, filed already and only to send. */
  filed?: SaleId;
}

/**
 * Files `ask.recipient` on the full invoice `ids.saleId`: the same customer's details as one R4 "S"
 * (`recordCustomerCorrection`), sent the way `ask.delivery` names, else the way the give-back form
 * would show (`readShownCorrectiveDelivery`); where {@link heldOf} is `nothing`, any customer's, and
 * never by default by email; else another customer, or any change to an invoice holding a
 * correction by differences, by {@link moveToCustomer}.
 */
export async function fileCustomer(
  tx: Transaction,
  deps: CustomerChangeDeps,
  cfg: SaleOriginConfig,
  ids: CustomerChangeIds,
  ask: CustomerAsk,
  actor: CustomerFiler,
): Promise<CustomerChangeFiled> {
  const { address, ...counterparty } = ask.recipient;
  const keeps = ask.filed || (await heldOf(tx, deps, cfg, ids.saleId)) === "nothing";
  try {
    const target = await correctionTargetFor(tx, ids.saleId);
    await requireCustomerCorrectable(tx, target, keeps ? undefined : counterparty);
  } catch (error) {
    if (moves(error)) return moveToCustomer(tx, deps, cfg, ids, ask, actor);
    throw error;
  }
  const chosen = keeps && ask.delivery?.byDefault === true ? undefined : ask.delivery;
  const delivery = await storedCorrectiveDelivery(
    tx,
    cfg,
    ids.contactId,
    // With no till that way may be an email whatever `deps` say.
    chosen ??
      (keeps && !isDeviceConfig(cfg)
        ? null
        : await readShownCorrectiveDelivery(tx, keeps ? {} : deps, cfg, ids.contactId)),
  );
  if (ask.filed) {
    const { filed, requestKey = correctiveRequestKey(filed) } = ask;
    await send(tx, deps, cfg, "sendFiledCorrective", requestKey, actor, filed, delivery);
    return { correctiveSaleId: filed, delivery };
  }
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
  const requestKey = ask.requestKey ?? correctiveRequestKey(fixed.saleId);
  await send(tx, deps, cfg, "sendFiledCorrective", requestKey, actor, fixed.saleId, delivery);
  return { correctiveSaleId: fixed.saleId, delivery };
}

/**
 * Moves the full invoice `ids.saleId` to `ask.recipient` (`recordCustomerReissue`): the credit goes
 * the way the give-back form would show (`readShownCorrectiveDelivery`); the new invoice the way
 * staff chose in `ask.delivery`, else the way the form would show for the credit when that way
 * prints, else the way the form would show with no email, since the address the invoice being left
 * went to is the old customer's. A way marked
 * `byDefault` is no choice of staff's, as it may be the old customer's address. Each document that
 * does not go out is recorded unsent (`sendFiledInvoice`).
 */
async function moveToCustomer(
  tx: Transaction,
  deps: CustomerChangeDeps,
  cfg: SaleOriginConfig,
  ids: CustomerChangeIds,
  ask: CustomerAsk,
  actor: CustomerFiler,
): Promise<CustomerChangeFiled> {
  // Read before the move, which makes the new invoice the target these reads follow.
  const shown = await readShownCorrectiveDelivery(tx, deps, cfg, ids.contactId);
  const delivery = await storedCorrectiveDelivery(tx, cfg, ids.contactId, ask.credit ?? shown);
  const chosen = ask.delivery?.byDefault === true ? undefined : ask.delivery;
  const noEmail = { invoiceEmailAvailable: () => Promise.resolve(false) };
  const paper = async () =>
    isDeviceConfig(cfg) ? readShownCorrectiveDelivery(tx, noEmail, cfg, ids.contactId) : null;
  const invoiceWay = await storedCorrectiveDelivery(
    tx,
    cfg,
    ids.contactId,
    chosen ?? (shown?.medium === "email" ? await paper() : shown),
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
  const creditKey = correctiveRequestKey(creditSaleId);
  await send(tx, deps, cfg, "sendFiledCorrective", creditKey, actor, creditSaleId, delivery);
  const requestKey = ask.requestKey ?? reissueRequestKey(invoiceSaleId);
  await send(tx, deps, cfg, "deliverReissue", requestKey, actor, invoiceSaleId, invoiceWay);
  return { correctiveSaleId: creditSaleId, delivery, invoiceSaleId };
}

/** Sends `saleId` as {@link sendFiledInvoice} does; with no till, on its department's receipt
 * printer when it has no `way` or cannot be emailed now. */
async function send(
  tx: Transaction,
  deps: CustomerChangeDeps,
  cfg: SaleOriginConfig,
  operation: "sendFiledCorrective" | "deliverReissue",
  requestKey: string,
  { personId }: CustomerFiler,
  saleId: SaleId,
  way: InvoiceCorrectionDelivery | null,
): Promise<void> {
  if (!isDeviceConfig(cfg) && (way === null || (await emailOff(tx, deps, operation, saleId, way))))
    return printOnDepartmentReceiptPrinter(tx, deps, cfg, saleId, personId);
  const request = { operation, requestKey, personId };
  await sendFiledInvoice(tx, deps, cfg, request, saleId, way ?? undefined);
}

/** Whether `way` is an email this box cannot send now; a check that throws counts as one. */
const emailOff = async (
  tx: Transaction,
  deps: Pick<CustomerChangeDeps, "invoiceEmailAvailable">,
  operation: "sendFiledCorrective" | "deliverReissue",
  saleId: SaleId,
  way: { medium: string } | null,
) =>
  way?.medium === "email" &&
  (await optionalDocument(tx, operation, saleId, () => readEmailNow(tx, deps, saleId)))
    ?.emailAvailable !== true;

/** Makes the receipt `id` a full invoice to `ask.recipient` (`recordReissue`), releases a collection
 * number waiting for the receipt, and sends both documents ({@link deliver}), the credit the way
 * `ask.credit` names when it is given. */
export async function makeFullInvoice(
  tx: Transaction,
  deps: Pick<CustomerChangeDeps, "backend" | "clock" | "invoiceEmailAvailable">,
  cfg: SaleOriginConfig,
  id: SaleId,
  ask: { recipient: InvoiceRecipient } & Sending,
  personId: string,
): Promise<{ creditSaleId: SaleId; invoiceSaleId: SaleId; sent: InvoiceDeliveryAttempt | null }> {
  const clock = await prepareIssueClock(tx, cfg, deps.clock);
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
    clock,
    // The caller has read the sale, or the bill it is of.
    locale: receipt!.locale,
    invoiceLocales: receipt!.invoiceLocales,
    operationDescription: await filedOrCurrentOperationDescription(tx, deps.backend, cfg, id),
  });
  await optionalDocument(tx, "releaseCollectionNumber", id, () => releaseCollectionNumber(tx, id));
  const written = { creditSaleId, invoiceSaleId };
  const sent = await deliver(tx, deps, cfg, personId, { ...ask, ...written });
  return { ...written, sent };
}

interface Sending {
  delivery: StagedInvoiceDelivery | null;
  credit?: { medium: "receipt" } | null;
  requestKey?: string;
}

/**
 * Sends the full invoice the way chosen, under `requestKey`, else its `reissueRequestKey`: on receipt
 * paper, the full invoice then the credit at the device's receipt printer; on A4, the full invoice to
 * the chosen A4 printer and the credit at the device's receipt printer; by email, both to the same
 * address, the credit under `reissueCreditRequestKey`, unless `credit` names its own way. Receipt
 * paper prints only where the device's profile may print receipts; with no device, what has no way or
 * cannot be emailed now also prints, on the department's receipt printer. Either document that queued
 * nothing is recorded as sent no way, so it shows as undelivered, unless that record fails too.
 * Answers the full invoice's attempt, null when it queued nothing or printed for the department.
 */
async function deliver(
  tx: Transaction,
  deps: Pick<CustomerChangeDeps, "backend" | "invoiceEmailAvailable">,
  cfg: SaleOriginConfig,
  personId: string,
  written: { creditSaleId: SaleId; invoiceSaleId: SaleId } & Sending,
): Promise<InvoiceDeliveryAttempt | null> {
  const { creditSaleId, invoiceSaleId } = written;
  const delivery = cfg.printsNothing && written.delivery?.medium === "a4" ? null : written.delivery;
  const { credit = delivery } = written;
  const requestKey = written.requestKey ?? reissueRequestKey(invoiceSaleId);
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
    (mayPrintRead ??=
      isDeviceConfig(cfg) && (await deviceMayPrintReceipts(tx, cfg.origin.deviceId)));
  const off = await emailOff(tx, deps, "deliverReissue", invoiceSaleId, delivery);
  const sent = await optionalDocument(tx, "deliverReissue", invoiceSaleId, async () => {
    if (!isDeviceConfig(cfg) && (off || (delivery?.medium ?? "receipt") === "receipt")) {
      await printOnDepartmentReceiptPrinter(tx, deps, cfg, invoiceSaleId, personId);
      return "department" as const;
    }
    if (delivery === null || off) return null;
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
    if (!isDeviceConfig(cfg) && (off || credit?.medium !== "email")) {
      await printOnDepartmentReceiptPrinter(tx, deps, cfg, creditSaleId, personId);
      return true;
    }
    if (credit === null || (off && credit.medium === "email")) return false;
    if (credit.medium === "email") {
      await reserveInvoiceDelivery(tx, creditSaleId, {
        ...credit,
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
          : unsentWay(delivery, off)),
      }),
    );
  if (creditSent !== true)
    await optionalDocument(tx, "deliverReissueCredit", creditSaleId, () =>
      recordUnsentInvoiceDelivery(tx, creditSaleId, {
        requestKey: creditRequestKey,
        personId,
        failureCode: null,
        ...unsentWay(credit, off),
      }),
    );
  return sent === "department" ? null : (sent ?? null);
}

/** The email the document was to go by, which this box could not send when `off`; else receipt paper. */
function unsentWay(delivery: StagedInvoiceDelivery | { medium: "receipt" } | null, off: boolean) {
  const failureCode = off ? ("transport_failed" as const) : null;
  return delivery?.medium === "email"
    ? { medium: "email" as const, recipient: delivery.recipient, failureCode }
    : { medium: "receipt" as const };
}
