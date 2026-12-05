import { eq } from "drizzle-orm";
import {
  correctionTargetFor,
  latestVersionOf,
  recordCustomerCorrection,
  requireCustomerCorrectable,
} from "@waitron/core";
import { readLiveSeriesIdTx, saleSettlements, sales, type Transaction } from "@waitron/db";
import { prepareIssueClock, type Counterparty } from "@waitron/fiscal";
import type { AuthzInput } from "@waitron/identity";
import { AppError, seriesId as brandSeriesId, type SaleId } from "@waitron/shared";
import {
  checkCorrectiveDelivery,
  readCorrectiveChoice,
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
import { openCorrectionOf } from "./invoice-correction-legs.js";
import { storedRecipientIdentifier, type InvoiceRecipient } from "./invoice-selection.js";
import { filedOrCurrentOperationDescription } from "./sale-operation-description.js";
import { readInvoiceNumber } from "./stored-order-lines.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import "./errors.js";

export type CustomerChangeDeps = Pick<
  InvoiceCorrectionDeps,
  "backend" | "clock" | "invoiceEmailAvailable"
> & {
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
  /** Whether the sale is a paid full invoice whose history admits a change of its customer. */
  offered: boolean;
  /** What the write refuses with: with `offered`, money moving on the invoice now; without, the
   * invoice's history, until a reissue is filed instead (5b). */
  refusal?: { code: string };
  delivery: CorrectiveChoice;
}

/** What a details fix filed, as its answer shows it. */
export interface CustomerChangeOutcome {
  kind: "details";
  corrective: { number: string; customer: string | null; sent: InvoiceDeliveryAttempt | null };
}

/** What a details fix records, so its answer can be read again. */
export interface CustomerChangeFiled {
  correctiveSaleId: string;
  delivery: Awaited<ReturnType<typeof storedCorrectiveDelivery>>;
}

const customerColumns = {
  counterpartyTaxId: sales.counterpartyTaxId,
  counterpartyLegalName: sales.counterpartyLegalName,
  counterpartyCountryCode: sales.counterpartyCountryCode,
  counterpartyIdentifierType: sales.counterpartyIdentifierType,
  counterpartyIdentifierCountryCode: sales.counterpartyIdentifierCountryCode,
  counterpartyAddress: sales.counterpartyAddress,
};

function customerOf(row: {
  counterpartyTaxId: string | null;
  counterpartyLegalName: string | null;
  counterpartyCountryCode: string | null;
  counterpartyIdentifierType: string | null;
  counterpartyIdentifierCountryCode: string | null;
  counterpartyAddress: string | null;
}): InvoiceRecipient {
  return {
    taxId: row.counterpartyTaxId!,
    legalName: row.counterpartyLegalName!,
    address: row.counterpartyAddress!,
    countryCode: row.counterpartyCountryCode!,
    ...storedRecipientIdentifier(
      row.counterpartyIdentifierType,
      row.counterpartyIdentifierCountryCode,
    ),
  };
}

/** The refusal a change of `ids`' customer meets now while money is moving on it: an open
 * give-back, then a pending card refund; null when none. */
async function movingMoneyRefusal(
  tx: Transaction,
  ids: CustomerChangeIds,
): Promise<AppError | null> {
  const correctionId = await openCorrectionOf(tx, ids.contactId);
  if (correctionId !== undefined)
    return new AppError("customer_change.give_back_open", { saleId: ids.saleId, correctionId });
  const pending = (await readRefundableTenders(tx, ids.contactId)).find(
    (row) => row.pendingRefundId !== null,
  );
  return pending === undefined
    ? null
    : new AppError("invoice_correction.refund_pending", {
        saleId: ids.saleId,
        refundId: pending.pendingRefundId!,
      });
}

async function isPaid(tx: Transaction, ids: CustomerChangeIds): Promise<boolean> {
  const [settled] = await tx
    .select({ id: saleSettlements.id })
    .from(saleSettlements)
    .where(eq(saleSettlements.saleId, ids.contactId));
  return settled !== undefined;
}

/** Whether `saleId` is a paid full invoice, not a corrective other than a replacement, and, when
 * it is, what core's `requireCustomerCorrectable` refuses a change of it with. */
async function offersChange(
  tx: Transaction,
  ids: CustomerChangeIds,
  sale: { correctsSaleId: string | null; replacesOriginal: boolean },
  target: SaleId,
): Promise<{ offered: boolean; refusal: AppError | null }> {
  if (sale.correctsSaleId !== null && !sale.replacesOriginal)
    return { offered: false, refusal: null };
  if (!(await isPaid(tx, ids))) return { offered: false, refusal: null };
  const refusal = await requireCustomerCorrectable(tx, target).then(
    () => null,
    (error: unknown) => {
      if (error instanceof AppError) return error;
      throw error;
    },
  );
  return { offered: refusal === null, refusal };
}

/** What Change customer shows for `ids.saleId` on `device`. */
export async function readCustomerChange(
  tx: Transaction,
  deps: Pick<CustomerChangeDeps, "invoiceEmailAvailable">,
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
  const delivery = await readCorrectiveChoice(tx, deps, cfg, device, ids.contactId);
  if (sale!.counterpartyTaxId === null) {
    return {
      customer: null,
      latestNumber: await readInvoiceNumber(tx, ids.saleId),
      offered: false,
      delivery,
    };
  }
  const target = await correctionTargetFor(tx, ids.saleId);
  const latest = await latestVersionOf(tx, target);
  const [latestRow] = await tx.select(customerColumns).from(sales).where(eq(sales.id, latest));
  const checked = await offersChange(tx, ids, sale!, target);
  const { offered } = checked;
  const refusal = offered ? await movingMoneyRefusal(tx, ids) : checked.refusal;
  return {
    customer: customerOf(latestRow!),
    latestNumber: await readInvoiceNumber(tx, latest),
    offered,
    ...(refusal !== null && { refusal: { code: refusal.code } }),
    delivery,
  };
}

/**
 * Corrects the details of the customer `ids.saleId`'s latest version names with an R4 "S"
 * (`recordCustomerCorrection`), then sends it the way `ask.delivery` names, else the
 * way the give-back form would show (`readShownCorrectiveDelivery`). Refused before anything is
 * written on a bill not paid yet (`customer_change.reopen_first`), while a give-back is open or a
 * card refund pending on the invoice, or when the way chosen is not offered to `actor.device`;
 * core refuses another customer, an invoice holding a correction by differences and details that
 * change nothing.
 */
export async function changeCustomerDetails(
  tx: Transaction,
  deps: CustomerChangeDeps,
  cfg: DeviceRequestConfig,
  ids: CustomerChangeIds,
  ask: { recipient: InvoiceRecipient; delivery?: CorrectiveDelivery },
  actor: { device: DeviceBinding; personId: string; authz: AuthzInput },
): Promise<CustomerChangeFiled> {
  if (!(await isPaid(tx, ids)))
    throw new AppError("customer_change.reopen_first", { saleId: ids.saleId });
  const refusal = await movingMoneyRefusal(tx, ids);
  if (refusal !== null) throw refusal;
  await requireEconomicWrite(tx, cfg, deps.admission);
  if (ask.delivery !== undefined)
    await checkCorrectiveDelivery(tx, deps, cfg, actor.device, ids.contactId, ask.delivery);
  const delivery = await storedCorrectiveDelivery(
    tx,
    cfg,
    ids.contactId,
    ask.delivery ?? (await readShownCorrectiveDelivery(tx, deps, cfg, ids.contactId)),
  );
  const { address, ...counterparty } = ask.recipient;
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
  cfg: DeviceRequestConfig,
  filed: CustomerChangeFiled,
): Promise<CustomerChangeOutcome> {
  const sent = await readSentCorrective(
    tx,
    cfg,
    { id: filed.correctiveSaleId, delivery: filed.delivery },
    filed.correctiveSaleId,
  );
  return {
    kind: "details",
    corrective: {
      number: sent!.invoiceNumber,
      customer: sent!.customerName,
      sent: sent!.delivery,
    },
  };
}
