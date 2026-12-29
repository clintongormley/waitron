import { eq } from "drizzle-orm";
import {
  correctionTargetFor,
  customerColumns,
  customerOfVersion,
  latestVersionOf,
  namesAlready,
  previewCustomerReissue,
  requireCustomerCorrectable,
  requireTaxpayerDomicile,
  type CustomerCorrectable,
} from "@waitron/core";
import { readTaxpayer, sales, type Transaction } from "@waitron/db";
import { authorize, type AuthzInput } from "@waitron/identity";
import { AppError, type SaleId } from "@waitron/shared";
import {
  checkCorrectiveDelivery,
  readCorrectiveChoices,
  readSentCorrective,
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
import { fileCustomer, heldOf, moves } from "./customer-reissue.js";
import { withEmailFailure, type EmailFailure } from "./unsent-email-cause.js";
import { storedInvoiceRecipient, type InvoiceRecipient } from "./invoice-selection.js";
import { readInvoiceNumber } from "./stored-order-lines.js";
import { refuseClosingFirst } from "./bill-reopen-close.js";
import {
  changeBack,
  leaveWaiting,
  reopenedBillOf,
  waitingViewOf,
  type WaitingChange,
  type WaitingView,
} from "./waiting-customer-change.js";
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
   * another {@link standingRefusal}; without, the invoice's history. */
  refusal?: { code: string; reason?: string };
  /** Whether a press keeping the customer's identifier moves the invoice too, as one holding a
   * correction by differences does. */
  alwaysMoves: boolean;
  /** Whether any press keeps the invoice ({@link heldOf}); it is sent as `moveDelivery` says. */
  neverMoves?: true;
  /** The invoice's bill is reopened, so a change waits for its close. */
  reopened?: true;
  /** The customer waiting for that close, whom the form opens with. */
  waiting?: WaitingView;
  delivery: CorrectiveChoice;
  /** What the form offers for the new invoice of a move: as `delivery`, but by default never to
   * the address the invoice being left went to, which is the old customer's ({@link fileCustomer}). */
  moveDelivery: CorrectiveChoice;
}

interface FiledDocument {
  saleId: string;
  number: string;
  customer: string | null;
  sent: (InvoiceDeliveryAttempt & { emailFailure?: EmailFailure }) | null;
}

/** What a change filed, as its answer shows it: a details fix, or a credit and a new invoice; or, on
 * a reopened bill, that nothing is filed yet ({@link WaitingChange}). */
export type CustomerChangeOutcome =
  | { kind: "details"; corrective: FiledDocument }
  | { kind: "reissued"; corrective: FiledDocument; invoice: FiledDocument }
  | Pick<WaitingChange, "kind">;

/** What a change records, so its answer can be read again; a move names its new invoice. */
export interface CustomerChangeFiled {
  correctiveSaleId: string;
  delivery: Awaited<ReturnType<typeof storedCorrectiveDelivery>>;
  invoiceSaleId?: string;
}

/** The refusal a change of `ids`' customer meets now, whatever its history: a bill of the invoice
 * copied from the old box whose table's payment is still unanswered, as the old box may already
 * have credited it; then an open give-back; then, unless a customer waits already (`waits`), who may
 * still be changed, an invoice last issued under another tax ID than the restaurant's, or, on one
 * the authority refused, a document it has still to answer; then a pending card refund; null when
 * none. */
async function standingRefusal(
  tx: Transaction,
  deps: Pick<CustomerChangeDeps, "backend">,
  cfg: DeviceRequestConfig,
  ids: CustomerChangeIds,
  workingOrderIds: string[],
  waits: boolean,
): Promise<AppError | null> {
  const copied = await unansweredCopiedBillRefusal(tx, workingOrderIds);
  if (copied !== null) return copied;
  const correctionId = await openCorrectionOf(tx, ids.contactId);
  if (correctionId !== undefined)
    return new AppError("customer_change.give_back_open", { saleId: ids.saleId, correctionId });
  if (!waits && (await issuedUnderAnotherTaxId(tx, deps, ids.saleId)))
    return new AppError("customer_change.tax_id_changed", { saleId: ids.saleId });
  if (!waits && (await heldOf(tx, deps, cfg, ids.saleId)) === "waiting")
    return new AppError("customer_change.unanswered", { saleId: ids.saleId });
  return pendingRefundRefusal(ids.saleId, await readRefundableTenders(tx, ids.contactId));
}

/** Whether the latest version of the invoice `saleId`, which a credit would name, was issued under a
 * tax ID other than the restaurant's now. */
async function issuedUnderAnotherTaxId(
  tx: Transaction,
  { backend }: Pick<CustomerChangeDeps, "backend">,
  saleId: SaleId,
): Promise<boolean> {
  const latest = await latestVersionOf(tx, await correctionTargetFor(tx, saleId));
  const filed = await backend.filedReceiptFor(tx, latest);
  return filed?.issuer !== undefined && filed.issuer.taxId !== (await readTaxpayer(tx))?.taxId;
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
  const { workingOrderIds } = await resolveTransactionScope(tx, ids.saleId);
  const reopened = await reopenedBillOf(tx, ids.saleId, workingOrderIds);
  const waits = reopened?.waiting !== undefined;
  const refusal = offered
    ? await standingRefusal(tx, deps, cfg, ids, workingOrderIds, waits)
    : checked.refusal;
  const { reason } = (refusal?.params ?? {}) as { reason?: string };
  return {
    customer: storedInvoiceRecipient(latestRow),
    latestNumber: await readInvoiceNumber(tx, latest),
    offered,
    ...(refusal !== null && { refusal: { code: refusal.code, ...(reason && { reason }) } }),
    alwaysMoves: checked.moves,
    ...(!checked.moves &&
      (await heldOf(tx, deps, cfg, ids.saleId)) === "nothing" && { neverMoves: true as const }),
    ...(reopened && { reopened: true, ...waitingViewOf(reopened.waiting) }),
    delivery,
    moveDelivery,
  };
}

const latestNumberOf = async (tx: Transaction, saleId: SaleId) =>
  readInvoiceNumber(tx, await latestVersionOf(tx, await correctionTargetFor(tx, saleId)));

/**
 * Files the customer `ask.recipient` on `ids.saleId` ({@link fileCustomer}). While the invoice's bill
 * is reopened nothing is filed: the customer waits for its close ({@link leaveWaiting}), or, changed
 * back to the one the invoice names, stops waiting. A payment on account's own invoice is filed now,
 * leaving such a bill as it is. Refused before anything is written on a bill copied from the old box whose
 * table's payment is unanswered (`copied_bill.unanswered`), when the till showed the bill reopened and
 * it no longer is, or showed another latest number (`bill.changed`), while a give-back is open or a card
 * refund pending on the invoice, or when the way chosen is not offered to `actor.device`; core refuses details that
 * change nothing. On an invoice the authority refused, or one last issued under another tax ID than the
 * restaurant's, {@link standingRefusal} refuses first unless a customer waits already.
 */
export async function changeCustomer(
  tx: Transaction,
  deps: CustomerChangeDeps,
  cfg: DeviceRequestConfig,
  ids: CustomerChangeIds,
  ask: {
    recipient: InvoiceRecipient;
    delivery?: CorrectiveDelivery;
    shownReopened?: boolean;
    /** The {@link CustomerChangeView} number the till showed. */
    shownNumber: string;
  },
  actor: { device: DeviceBinding; personId: string; authz: AuthzInput },
): Promise<CustomerChangeFiled | WaitingChange> {
  const { workingOrderIds } = await resolveTransactionScope(tx, ids.saleId);
  const reopened = await reopenedBillOf(tx, ids.saleId, workingOrderIds);
  const waits = reopened?.waiting !== undefined;
  const refusal = await standingRefusal(tx, deps, cfg, ids, workingOrderIds, waits);
  if (refusal !== null) throw refusal;
  await requireEconomicWrite(tx, cfg, deps.admission);
  if (ask.delivery !== undefined)
    await checkCorrectiveDelivery(tx, deps, cfg, actor.device, ids.contactId, ask.delivery);
  if (
    (reopened === undefined && ask.shownReopened) ||
    ask.shownNumber !== (await latestNumberOf(tx, ids.saleId))
  )
    throw new AppError("bill.changed", { workingOrderId: workingOrderIds[0]! });
  if (reopened !== undefined) {
    const { billId, invoiceSaleId } = reopened;
    const { personId, authz } = actor;
    await refuseClosingFirst(tx, [billId], personId);
    if (waits && (await namesAlready(tx, deps.backend, invoiceSaleId, ask.recipient)))
      return changeBack(tx, billId);
    const { authorizedBy } = await authorize(tx, { ...authz, permission: "sale.rectify" });
    const waiting = {
      billId,
      invoiceSaleId,
      customer: ask.recipient,
      askedBy: personId,
      approvedBy: authorizedBy,
      // A way nobody chose is worked out again at the close, which may be on another till.
      delivery:
        ask.delivery === undefined || ask.delivery.byDefault === true
          ? null
          : ({ by: "customer_change", way: ask.delivery } as const),
    };
    return leaveWaiting(tx, deps, cfg, waiting, async (trying) => {
      if ((await correctionTargetFor(tx, invoiceSaleId)) !== invoiceSaleId) return "new";
      // The close tried has filed the customer, unless it left the invoice at nothing: this then refuses.
      if (!(await namesAlready(tx, deps.backend, invoiceSaleId, ask.recipient)))
        await fileCustomer(tx, trying, cfg, ids, { recipient: ask.recipient }, actor);
      return "corrected";
    });
  }
  return fileCustomer(tx, deps, cfg, ids, ask, actor);
}

/** The answer to the press that filed `filed`. */
export async function readCustomerChangeOutcome(
  tx: Transaction,
  deps: Pick<CustomerChangeDeps, "invoiceEmailAvailable">,
  cfg: DeviceRequestConfig,
  filed: CustomerChangeFiled | WaitingChange,
): Promise<CustomerChangeOutcome> {
  if ("kind" in filed) return { kind: filed.kind };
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
