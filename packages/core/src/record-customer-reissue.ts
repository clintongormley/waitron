// Side-effect only: registers this package's error codes (./errors.ts).
import "./errors.js";
import { and, eq, inArray, isNotNull, or } from "drizzle-orm";
import { billAdvances, saleLines, saleReissues, sales } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import {
  AppError,
  centsToDecimal,
  compareDecimal,
  decimal,
  negateDecimal,
  saleId as brandSaleId,
} from "@waitron/shared";
import type { NodeId, SaleId, SaleOrigin, SeriesId } from "@waitron/shared";
import type { Counterparty, FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { authorize, type AuthzInput } from "@waitron/identity";
import { refuseCreditCorrection, requireTaxpayerDomicile } from "./correction-eligibility.js";
import { readCorrectionAdmission } from "./correction-history.js";
import { correctionTargetFor } from "./correction-target.js";
import {
  checkedCounterparty,
  customerOfVersion,
  requireRecipientAddress,
  sameStoredCustomer,
  storedCustomerOf,
} from "./counterparty.js";
import { recordApprovedCorrection } from "./record-correction.js";
import {
  anyVoided,
  copiedReceiptFacts,
  moneyMoving,
  oneReadingOf,
  readSale,
  refusal,
} from "./reissue-checks.js";
import { authorizeWaitingCustomer, type WaitingApproval } from "./waiting-customer.js";
import { writeSale } from "./record-sale.js";
import { standingCreditAndLines, type StandingCreditRead } from "./standing-credit.js";

export interface RecordCustomerReissueInput {
  origin: SaleOrigin;
  nodeId: NodeId;
  /** The full invoice to move, or its replacement; a link's original answers its new invoice. */
  originalSaleId: SaleId;
  counterparty: Counterparty;
  recipientAddress: string;
  /** The node's live `full` series, which numbers the new invoice. */
  fullSeriesId: SeriesId;
  /** The node's live `full_corrective` series, which numbers the credit. */
  correctiveSeriesId: SeriesId;
  /** Checked against permission `sale.rectify`, or read from the bill's waiting customer
   * (`authorizeWaitingCustomer`). */
  authz: AuthzInput | WaitingApproval;
  /** Read once; both documents carry that one reading. */
  clock: TrustedClock;
  operatorId: string;
  locale: string;
  invoiceLocales: string[];
  operationDescription: string;
}

interface AdmittedMove<Approval> extends StandingCreditRead {
  approval: Approval;
  original: NonNullable<Awaited<ReturnType<typeof readSale>>>;
  /** The bill's first sale. */
  rootId: SaleId;
  target: SaleId;
}

/**
 * Invoices a full invoice again: an R4 credit to zero of what the invoice still stands at,
 * naming its customer; a full invoice to `counterparty` for the same lines and amount,
 * carrying the original's day of operation; and the `sale_reissues` row linking the two to the
 * bill's first sale, which keeps the payments: neither document moves money. A later move credits
 * the invoice of the move before it. Refused, with nothing written, as
 * {@link previewCustomerReissue} refuses, with a session that does not hold `sale.rectify`
 * (`authorization.not_permitted`) refused before anything about the invoice's customer; then a
 * missing address or a customer the country pack refuses (`counterparty.invalid`); then the
 * customer and address the invoice's latest version already names, compared as the new invoice
 * would store them (`sale.customer_unchanged`); then as `recordCorrection` refuses the credit and
 * `writeSale` the new invoice (their series, for one).
 */
export async function recordCustomerReissue(
  tx: Transaction,
  backend: FiscalBackend,
  input: RecordCustomerReissueInput,
): Promise<{ creditSaleId: SaleId; invoiceSaleId: SaleId }> {
  const { authz, counterparty, recipientAddress: address } = input;
  const admitted = await admitCustomerReissue(
    tx,
    backend,
    input.originalSaleId,
    input.nodeId,
    (target) =>
      "waitingCustomerOf" in authz
        ? authorizeWaitingCustomer(tx, {
            billId: authz.waitingCustomerOf,
            target,
            counterparty,
            address,
          })
        : authorize(tx, { ...authz, permission: "sale.rectify" }),
  );
  requireRecipientAddress(input.recipientAddress);
  const customer = storedCustomerOf(
    checkedCounterparty(backend, input.counterparty),
    input.recipientAddress,
  );
  // Compared as `writeSale` stores the new invoice's customer.
  if (sameStoredCustomer(customer, await customerOfVersion(tx, admitted.latest)))
    throw new AppError("sale.customer_unchanged", { saleId: admitted.target });
  const clock = oneReadingOf(input.clock);
  const credit = await recordApprovedCorrection(tx, backend, {
    origin: input.origin,
    operationDescription: input.operationDescription,
    nodeId: input.nodeId,
    seriesId: input.correctiveSeriesId,
    correctsSaleId: admitted.target,
    total: admitted.credit.total,
    lines: admitted.credit.lines,
    wholeInvoice: true,
    keepDeductions: true,
    fullInvoice: true,
    reason: "other",
    authz: { approvedBy: admitted.approval.authorizedBy },
    clock,
  });
  // The new invoice repeats the credit as stored, so the two cancel to the cent.
  const [stored] = await tx
    .select({ total: sales.total, vatBreakdown: sales.vatBreakdown })
    .from(sales)
    .where(eq(sales.id, credit.saleId));
  const facts = copiedReceiptFacts(admitted.original);
  const invoice = await writeSale(tx, backend, {
    origin: input.origin,
    operationDescription: input.operationDescription,
    nodeId: input.nodeId,
    seriesId: input.fullSeriesId,
    counterparty: input.counterparty,
    recipientAddress: input.recipientAddress,
    locale: input.locale,
    invoiceLocales: input.invoiceLocales,
    total: centsToDecimal(-stored!.total),
    vatBreakdown: stored!.vatBreakdown.map((group) => ({
      rate: decimal(group.rate),
      base: negateDecimal(decimal(group.base)),
      tax: negateDecimal(decimal(group.tax)),
    })),
    lines: admitted.lines,
    clock,
    settlement: { kind: "deferred" },
    operatorId: input.operatorId,
    operationDate: admitted.standing.operationDay,
    ...(facts === undefined ? {} : { receipt: facts }),
  });
  await tx.insert(saleReissues).values({
    originalSaleId: admitted.rootId,
    creditSaleId: credit.saleId,
    invoiceSaleId: invoice.saleId,
  });
  return { creditSaleId: credit.saleId, invoiceSaleId: invoice.saleId };
}

/** The refusal {@link recordCustomerReissue} would give `saleId`, with nothing written; none when
 * it would move it. */
export async function previewCustomerReissue(
  tx: Transaction,
  backend: FiscalBackend,
  saleId: SaleId,
  nodeId: NodeId,
): Promise<void> {
  await admitCustomerReissue(tx, backend, saleId, nodeId, () => Promise.resolve(null));
}

/**
 * Refused in this order: an unknown sale; a credit or a credit's replacement; whatever `approve`
 * refuses, asked for the invoice's correction target; a sale naming nobody
 * (`sale.correction_unsupported`); a corrective other than a replacement (`is_corrective`); a
 * voided one; one with a give-back open; one with a card refund pending; one that took off an
 * advance naming a customer, or a receipt since made a full invoice (`advance_taken_off`); an
 * advance a bill holds or took off, or one already invoiced again (`is_advance`), so a booking's
 * payment on account, not taken off yet, issued as a full invoice from the start can be moved once;
 * what the regime does not admit a correction of; one standing at zero (`nothing_left`); no
 * registered business address (`fiscal.taxpayer_domicile_missing`).
 */
async function admitCustomerReissue<Approval>(
  tx: Transaction,
  backend: FiscalBackend,
  saleId: SaleId,
  nodeId: NodeId,
  approve: (target: SaleId) => Promise<Approval>,
): Promise<AdmittedMove<Approval>> {
  const asked = await readSale(tx, saleId);
  if (asked === undefined) throw new AppError("sale.not_found", { saleId });
  await refuseCreditCorrection(tx, saleId);
  const target = await correctionTargetFor(tx, saleId);
  // Before anything about the invoice's customer, so a session that may not correct cannot learn
  // whether the invoice names a customer, or whether the details typed are its customer's.
  const approval = await approve(target);
  const standsAs = target === saleId ? asked : (await readSale(tx, target))!;
  const original =
    standsAs.replacesOriginal && standsAs.correctsSaleId !== null
      ? (await readSale(tx, brandSaleId(standsAs.correctsSaleId)))!
      : standsAs;
  if (original.counterpartyTaxId === null)
    throw new AppError("sale.correction_unsupported", { saleId });
  if (original.correctsSaleId !== null) throw refusal(saleId, "is_corrective");
  const originalId = brandSaleId(original.id);
  const either = [originalId, target];

  // The bill's first sale, which keeps the payments.
  const [link] = await tx
    .select({ rootId: saleReissues.originalSaleId })
    .from(saleReissues)
    .where(eq(saleReissues.invoiceSaleId, originalId));
  const rootId = brandSaleId(link?.rootId ?? originalId);
  const bill = [rootId, ...either];

  if (await anyVoided(tx, either)) throw refusal(saleId, "voided");

  const moving = await moneyMoving(tx, bill, rootId);
  if (moving !== null) throw refusal(saleId, moving);

  // Admitted only where every advance taken off is a receipt never made a full invoice (decisions
  // P16 and P17, docs/superpowers/plans/2026-11-28-substitution-2-full-invoice-changes.md).
  const [invoicedAdvance] = await tx
    .select({ id: saleLines.id })
    .from(saleLines)
    .innerJoin(sales, eq(sales.id, saleLines.deductsSaleId))
    .leftJoin(saleReissues, eq(saleReissues.originalSaleId, saleLines.deductsSaleId))
    .where(
      and(
        inArray(saleLines.saleId, either),
        or(isNotNull(sales.counterpartyTaxId), isNotNull(saleReissues.id)),
      ),
    );
  if (invoicedAdvance !== undefined) throw refusal(saleId, "advance_taken_off");

  const [takenOff] = await tx
    .select({ id: saleLines.id })
    .from(saleLines)
    .where(inArray(saleLines.deductsSaleId, bill));
  const [asAdvance] = await tx
    .select({ id: billAdvances.id })
    .from(billAdvances)
    .where(inArray(billAdvances.advanceSaleId, bill));
  // A booking's payment has no `bill_advances` row until a bill takes it off.
  const [onAccount] =
    link === undefined
      ? []
      : await tx
          .select({ id: saleLines.id })
          .from(saleLines)
          .where(
            and(eq(saleLines.saleId, rootId), eq(saleLines.advanceRole, "payment_on_account")),
          );
  if (takenOff !== undefined || asAdvance !== undefined || onAccount !== undefined)
    throw refusal(saleId, "is_advance");

  const admission = await readCorrectionAdmission(tx, backend, target, nodeId);
  if (!admission.eligible)
    throw new AppError("sale.correction_not_admitted", { reason: admission.reason });

  const read = await standingCreditAndLines(tx, target, undefined, { keepDeductions: true });
  if (compareDecimal(read.credit.total, decimal("0.00")) >= 0)
    throw refusal(saleId, "nothing_left");
  await requireTaxpayerDomicile(tx);
  return { ...read, approval, original, rootId, target };
}
