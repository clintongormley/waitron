// Side-effect only: registers this package's error codes (./errors.ts).
import "./errors.js";
import { and, eq, inArray, isNotNull, or } from "drizzle-orm";
import { billAdvances, saleLines, saleReissues, saleSettlements, sales } from "@waitron/db";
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
import { recordCorrection } from "./record-correction.js";
import {
  anyVoided,
  copiedReceiptFacts,
  moneyMoving,
  oneReadingOf,
  readSale,
  refusal,
} from "./reissue-checks.js";
import { writeSale } from "./record-sale.js";
import { recordCheckRefuses } from "./restatement-figures.js";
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
  authz: AuthzInput;
  /** Read once; both documents carry that one reading. */
  clock: TrustedClock;
  operatorId: string;
  locale: string;
  invoiceLocales: string[];
  operationDescription: string;
}

interface AdmittedMove extends StandingCreditRead {
  original: NonNullable<Awaited<ReturnType<typeof readSale>>>;
  originalId: SaleId;
  target: SaleId;
}

/**
 * Invoices a paid full invoice again: an R4 credit to zero of what the invoice still stands at,
 * naming its customer; a full invoice to `counterparty` for the same lines and amount,
 * carrying the original's day of operation; and the `sale_reissues` row linking the three. Neither
 * document moves money: the original keeps its payments. Refused, with nothing written, as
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
  const admitted = await admitCustomerReissue(
    tx,
    backend,
    input.originalSaleId,
    input.nodeId,
    input.authz,
  );
  requireRecipientAddress(input.recipientAddress);
  const customer = storedCustomerOf(
    checkedCounterparty(backend, input.counterparty),
    input.recipientAddress,
  );
  // Compared as `writeSale` stores the new invoice's customer, so a move that changes nothing
  // files nothing and leaves the invoice's one move unused.
  if (sameStoredCustomer(customer, await customerOfVersion(tx, admitted.latest)))
    throw new AppError("sale.customer_unchanged", { saleId: admitted.target });
  const clock = oneReadingOf(input.clock);
  const credit = await recordCorrection(tx, backend, {
    origin: input.origin,
    operationDescription: input.operationDescription,
    nodeId: input.nodeId,
    seriesId: input.correctiveSeriesId,
    correctsSaleId: admitted.target,
    total: admitted.credit.total,
    lines: admitted.credit.lines,
    wholeInvoice: true,
    fullInvoice: true,
    reason: "other",
    authz: input.authz,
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
    originalSaleId: admitted.originalId,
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
  await admitCustomerReissue(tx, backend, saleId, nodeId);
}

/**
 * Refused in this order: an unknown sale; a credit or a credit's replacement; with `authz`, a
 * session that does not hold `sale.rectify` (`authorization.not_permitted`); a sale naming nobody
 * (`sale.correction_unsupported`); a corrective other than a replacement (`is_corrective`); a full
 * invoice that is a link's new invoice, its original's included (`already_moved`); a voided one;
 * one not paid yet; one with a give-back open; one with a card refund pending; one that took an
 * advance off or was taken off as one; one issued as an advance, taken off or not (`is_advance`);
 * what the regime does not admit a correction of; one standing at zero (`nothing_left`); one
 * standing at figures the record check would refuse on the new invoice (`left_not_invoiceable`); no
 * registered business address (`fiscal.taxpayer_domicile_missing`).
 */
async function admitCustomerReissue(
  tx: Transaction,
  backend: FiscalBackend,
  saleId: SaleId,
  nodeId: NodeId,
  authz?: AuthzInput,
): Promise<AdmittedMove> {
  const asked = await readSale(tx, saleId);
  if (asked === undefined) throw new AppError("sale.not_found", { saleId });
  await refuseCreditCorrection(tx, saleId);
  // Before anything about the invoice's customer, so a session that may not correct cannot learn
  // whether the invoice names a customer, or whether the details typed are its customer's.
  if (authz !== undefined)
    await authorize(tx, {
      sessionId: authz.sessionId,
      permission: "sale.rectify",
      override: authz.override,
    });
  const target = await correctionTargetFor(tx, saleId);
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

  const [moved] = await tx
    .select({ id: saleReissues.id })
    .from(saleReissues)
    .where(eq(saleReissues.invoiceSaleId, originalId));
  if (moved !== undefined) throw refusal(saleId, "already_moved");

  if (await anyVoided(tx, either)) throw refusal(saleId, "voided");

  const [settled] = await tx
    .select({ id: saleSettlements.id })
    .from(saleSettlements)
    .where(eq(saleSettlements.saleId, originalId));
  if (settled === undefined) throw refusal(saleId, "unpaid");

  const moving = await moneyMoving(tx, either, originalId);
  if (moving !== null) throw refusal(saleId, moving);

  const [advance] = await tx
    .select({ id: saleLines.id })
    .from(saleLines)
    .where(
      or(
        and(inArray(saleLines.saleId, either), isNotNull(saleLines.deductsSaleId)),
        inArray(saleLines.deductsSaleId, either),
      ),
    );
  if (advance !== undefined) throw refusal(saleId, "advance_taken_off");

  const [asAdvance] = await tx
    .select({ id: billAdvances.id })
    .from(billAdvances)
    .where(inArray(billAdvances.advanceSaleId, either));
  if (asAdvance !== undefined) throw refusal(saleId, "is_advance");

  const admission = await readCorrectionAdmission(tx, backend, target, nodeId);
  if (!admission.eligible)
    throw new AppError("sale.correction_not_admitted", { reason: admission.reason });

  const read = await standingCreditAndLines(tx, target);
  if (compareDecimal(read.credit.total, decimal("0.00")) >= 0)
    throw refusal(saleId, "nothing_left");
  // The new invoice files what the credit takes off, rate by rate, and unlike the credit it is not
  // a correction by differences, so the record check holds its VAT to its base.
  if (recordCheckRefuses(read.standing)) throw refusal(saleId, "left_not_invoiceable");
  await requireTaxpayerDomicile(tx);
  return { ...read, original, originalId, target };
}
