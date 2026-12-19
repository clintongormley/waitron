import { eq } from "drizzle-orm";
import {
  correctionTargetFor,
  customerColumns,
  customerOfVersion,
  latestVersionOf,
  previewCustomerReissue,
  recordCustomerCorrection,
  requireCustomerCorrectable,
  requireTaxpayerDomicile,
  type CustomerCorrectable,
} from "@waitron/core";
import { readLiveSeriesIdTx, sales, type Transaction } from "@waitron/db";
import { prepareIssueClock, type Counterparty } from "@waitron/fiscal";
import type { AuthzInput } from "@waitron/identity";
import { AppError, seriesId as brandSeriesId, type SaleId } from "@waitron/shared";
import {
  checkCorrectiveDelivery,
  readCorrectiveChoices,
  readSentCorrective,
  readShownCorrectiveDelivery,
  sendFiledCorrective,
  storedCorrectiveDelivery,
  type CorrectiveChoice,
  type CorrectiveDelivery,
} from "./corrective-delivery.js";
import type { DeviceBinding } from "./device-session.js";
import type { InvoiceDeliveryAttempt } from "./invoice-delivery-status.js";
import type { InvoiceCorrectionDeps } from "./invoice-corrections.js";
import { unansweredCopiedBillRefusal } from "./copied-bill-mark.js";
import { resolveTransactionScope } from "./find-bill-transactions.js";
import { openCorrectionOf } from "./invoice-correction-legs.js";
import { moveToCustomer } from "./customer-reissue.js";
import { withEmailFailure, type EmailFailure } from "./unsent-email-cause.js";
import { storedInvoiceRecipient, type InvoiceRecipient } from "./invoice-selection.js";
import { filedOrCurrentOperationDescription } from "./sale-operation-description.js";
import { readInvoiceNumber } from "./stored-order-lines.js";
import { closeReopenedBillsFirst } from "./bill-reopen-close.js";
import type { TillSaleDeps } from "./working-order-context.js";
import { pendingRefundRefusal, readRefundableTenders } from "./tender-refund-balance.js";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import "./errors.js";

export type CustomerChangeDeps = Pick<
  InvoiceCorrectionDeps,
  "backend" | "clock" | "invoiceEmailAvailable"
> &
  Pick<TillSaleDeps, "db" | "log"> & {
    admission: TradingAdmission;
  };

/** A full invoice, the fiscal target as the till names it, and the sale holding its payments, on
 * which its give-backs are opened (`paymentSaleOf`). */
export interface CustomerChangeIds {
  saleId: SaleId;
  contactId: SaleId;
}

/** What Change customer offers for a sale. */
export interface CustomerChangeView {
  /** The customer the invoice's latest version names; null for a sale naming none. */
  customer: InvoiceRecipient | null;
  /** The latest version's invoice number. */
  latestNumber: string;
  /** Whether the sale is a full invoice whose history admits a change of its customer. */
  offered: boolean;
  /** A reason the write would refuse the invoice: with `offered`, an unanswered copied bill or
   * money moving on the invoice now; without, the invoice's history. */
  refusal?: { code: string };
  /** Whether a press keeping the customer's identifier moves the invoice too, as one holding a
   * correction by differences does. */
  alwaysMoves: boolean;
  delivery: CorrectiveChoice;
  /** What the form offers for the new invoice of a move: as `delivery`, but by default never to
   * the address the original went to, which is the old customer's ({@link moveToCustomer}). */
  moveDelivery: CorrectiveChoice;
}

interface FiledDocument {
  saleId: string;
  number: string;
  customer: string | null;
  sent: (InvoiceDeliveryAttempt & { emailFailure?: EmailFailure }) | null;
}

/** What a change filed, as its answer shows it: a details fix, or a credit and a new invoice. */
export type CustomerChangeOutcome =
  | { kind: "details"; corrective: FiledDocument }
  | { kind: "reissued"; corrective: FiledDocument; invoice: FiledDocument };

/** What a change records, so its answer can be read again; a move names its new invoice. */
export interface CustomerChangeFiled {
  correctiveSaleId: string;
  delivery: Awaited<ReturnType<typeof storedCorrectiveDelivery>>;
  invoiceSaleId?: string;
}

/** Core's refusals of a details fix that a move to the customer asked for answers instead. */
const MOVES = new Set(["sale.customer_different", "sale.customer_fix_after_difference"]);

const moves = (error: unknown) => error instanceof AppError && MOVES.has(error.code);

/** The refusal a change of `ids`' customer meets now, whatever its history: a bill of the invoice
 * copied from the old box whose table's payment is still unanswered, as the old box may already
 * have credited it; then an open give-back, then a pending card refund; null when none. */
async function standingRefusal(
  tx: Transaction,
  ids: CustomerChangeIds,
  workingOrderIds: string[],
): Promise<AppError | null> {
  const copied = await unansweredCopiedBillRefusal(tx, workingOrderIds);
  if (copied !== null) return copied;
  const correctionId = await openCorrectionOf(tx, ids.contactId);
  if (correctionId !== undefined)
    return new AppError("customer_change.give_back_open", { saleId: ids.saleId, correctionId });
  return pendingRefundRefusal(ids.saleId, await readRefundableTenders(tx, ids.contactId));
}

/** Core's `requireCustomerCorrectable` answer for `target`, or the refusal it throws, then a missing
 * business address (`requireTaxpayerDomicile`), which the write also refuses; neither for a
 * corrective other than a replacement. An invoice holding a correction by
 * differences is offered when it could be moved (`previewCustomerReissue`), else refused as that
 * move would be. */
async function offersChange(
  tx: Transaction,
  deps: Pick<CustomerChangeDeps, "backend">,
  cfg: DeviceRequestConfig,
  ids: CustomerChangeIds,
  sale: { correctsSaleId: string | null; replacesOriginal: boolean },
  target: SaleId,
): Promise<{
  correctable: CustomerCorrectable | null;
  offered: boolean;
  /** Offered only as a move, whatever the customer's identifier. */
  moves: boolean;
  refusal: AppError | null;
}> {
  const none = { correctable: null, offered: false, moves: false, refusal: null };
  if (sale.correctsSaleId !== null && !sale.replacesOriginal) return none;
  const refused = (error: unknown) => {
    if (error instanceof AppError) return { ...none, refusal: error };
    throw error;
  };
  try {
    const correctable = await requireCustomerCorrectable(tx, target);
    await requireTaxpayerDomicile(tx);
    return { correctable, offered: true, moves: false, refusal: null };
  } catch (error) {
    if (!moves(error)) return refused(error);
  }
  return previewCustomerReissue(tx, deps.backend, ids.saleId, cfg.nodeId).then(
    () => ({ ...none, offered: true, moves: true }),
    refused,
  );
}

/** What Change customer shows for `ids.saleId` on `device`. */
export async function readCustomerChange(
  tx: Transaction,
  deps: Pick<CustomerChangeDeps, "backend" | "invoiceEmailAvailable">,
  cfg: DeviceRequestConfig,
  device: DeviceBinding,
  ids: CustomerChangeIds,
): Promise<CustomerChangeView> {
  // `checkAccess` has refused a sale that does not exist.
  const [sale] = await tx
    .select({
      ...customerColumns,
      correctsSaleId: sales.correctsSaleId,
      replacesOriginal: sales.replacesOriginal,
    })
    .from(sales)
    .where(eq(sales.id, ids.saleId));
  const { choice: delivery, withoutEmail } = await readCorrectiveChoices(
    tx,
    deps,
    cfg,
    device,
    ids.contactId,
  );
  const moveDelivery = { ...delivery, ...withoutEmail };
  if (sale!.counterpartyTaxId === null) {
    return {
      customer: null,
      latestNumber: await readInvoiceNumber(tx, ids.saleId),
      offered: false,
      alwaysMoves: false,
      delivery,
      moveDelivery,
    };
  }
  const target = await correctionTargetFor(tx, ids.saleId);
  const checked = await offersChange(tx, deps, cfg, ids, sale!, target);
  const latest = checked.correctable?.latestId ?? (await latestVersionOf(tx, target));
  const latestRow = checked.correctable?.latest ?? (await customerOfVersion(tx, latest));
  const offered = checked.offered;
  const refusal = offered
    ? await standingRefusal(
        tx,
        ids,
        (await resolveTransactionScope(tx, ids.saleId)).workingOrderIds,
      )
    : checked.refusal;
  return {
    customer: storedInvoiceRecipient(latestRow),
    latestNumber: await readInvoiceNumber(tx, latest),
    offered,
    ...(refusal !== null && { refusal: { code: refusal.code } }),
    alwaysMoves: checked.moves,
    delivery,
    moveDelivery,
  };
}

/**
 * Corrects the details of the customer `ids.saleId`'s latest version names with an R4 "S"
 * (`recordCustomerCorrection`), then sends it the way `ask.delivery` names, else the
 * way the give-back form would show (`readShownCorrectiveDelivery`); another customer, or any
 * change to an invoice holding a correction by differences, moves the invoice instead
 * (`moveToCustomer`). A bill of the invoice still reopened is closed first
 * ({@link closeReopenedBillsFirst}). Refused before anything is written on a bill copied from the old box whose
 * table's payment is unanswered (`copied_bill.unanswered`), while a give-back is open or a card
 * refund pending on the invoice, or when the way chosen is not offered to `actor.device`; core refuses details that
 * change nothing.
 */
export async function changeCustomer(
  tx: Transaction,
  deps: CustomerChangeDeps,
  cfg: DeviceRequestConfig,
  ids: CustomerChangeIds,
  ask: { recipient: InvoiceRecipient; delivery?: CorrectiveDelivery },
  actor: { device: DeviceBinding; personId: string; authz: AuthzInput },
): Promise<CustomerChangeFiled> {
  const { workingOrderIds } = await resolveTransactionScope(tx, ids.saleId);
  const refusal = await standingRefusal(tx, ids, workingOrderIds);
  if (refusal !== null) throw refusal;
  await requireEconomicWrite(tx, cfg, deps.admission);
  if (ask.delivery !== undefined)
    await checkCorrectiveDelivery(tx, deps, cfg, actor.device, ids.contactId, ask.delivery);
  // The change then corrects, or credits, the invoice as the close leaves it standing.
  await closeReopenedBillsFirst(tx, deps, cfg, workingOrderIds, actor.personId);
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

/** The answer to the press that filed `filed`. */
export async function readCustomerChangeOutcome(
  tx: Transaction,
  deps: Pick<CustomerChangeDeps, "invoiceEmailAvailable">,
  cfg: DeviceRequestConfig,
  filed: CustomerChangeFiled,
): Promise<CustomerChangeOutcome> {
  const sent = await readSentCorrective(
    tx,
    cfg,
    { id: filed.correctiveSaleId, delivery: filed.delivery },
    filed.correctiveSaleId,
  );
  const corrective = {
    saleId: filed.correctiveSaleId,
    number: sent!.invoiceNumber,
    customer: sent!.customerName,
    sent: await withEmailFailure(tx, deps, filed.correctiveSaleId, sent!.delivery),
  };
  if (filed.invoiceSaleId === undefined) return { kind: "details", corrective };
  const invoice = await readSentCorrective(
    tx,
    cfg,
    { id: filed.invoiceSaleId, delivery: null },
    filed.invoiceSaleId,
  );
  return {
    kind: "reissued",
    corrective,
    invoice: {
      saleId: filed.invoiceSaleId,
      number: invoice!.invoiceNumber,
      customer: invoice!.customerName,
      sent: await withEmailFailure(tx, deps, filed.invoiceSaleId, invoice!.delivery),
    },
  };
}
