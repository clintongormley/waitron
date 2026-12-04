// Side-effect only: registers this package's error codes (./errors.ts).
import "./errors.js";
import { eq } from "drizzle-orm";
import {
  allocateInvoiceNumber,
  insertInChunks,
  saleLines,
  saleVoids,
  sales,
  newId,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { AppError, centsToDecimal, decimal } from "@waitron/shared";
import type { NodeId, SaleId, SaleOrigin, SeriesId } from "@waitron/shared";
import type { FiscalBackend, FiscalRecordRef, TrustedClock } from "@waitron/fiscal";
import { authorize, authorizeManager, type AuthzInput } from "@waitron/identity";
import { insertSale } from "./insert-sale.js";
import { recordIncident } from "./incidents.js";
import type { IncidentSeverity } from "./incidents.js";
import { storedCounterparty } from "./counterparty.js";
import { requireCorrectiveSeries } from "./corrective-series.js";
import {
  refuseCreditReplacementTarget,
  requireTaxpayerDomicile,
} from "./correction-eligibility.js";
import { latestVersionOf, replacementOrSelf } from "./correction-target.js";

const customerColumns = {
  counterpartyTaxId: sales.counterpartyTaxId,
  counterpartyLegalName: sales.counterpartyLegalName,
  counterpartyCountryCode: sales.counterpartyCountryCode,
  counterpartyIdentifierType: sales.counterpartyIdentifierType,
  counterpartyIdentifierCountryCode: sales.counterpartyIdentifierCountryCode,
  counterpartyAddress: sales.counterpartyAddress,
};

export interface RecordReplacementInput {
  origin: SaleOrigin;
  operationDescription: string;
  /** The node that issues the replacement and whose chain it extends. */
  nodeId: NodeId;
  /** This node's live `full_corrective` series when the original names a customer, else its
   * `corrective` one. */
  seriesId: SeriesId;
  /** The invoice the replacement takes the place of. */
  correctsSaleId: SaleId;
  /** The day the original sale really happened, `YYYY-MM-DD`, handed to the backend as is. */
  operationDate?: string;
  /** Checked against permission `sale.rectify`; the authorizer is recorded on the sale. */
  authz: AuthzInput | { managementSessionId: string };
  clock: TrustedClock;
}

/**
 * Records a corrective invoice by replacement: a new invoice, numbered from the corrective
 * series, carrying the original's own total, stored VAT split and lines in its place. It takes no
 * amounts from the caller. Its own refusals come before a number is allocated; the fiscal backend's
 * come after it, inside the same transaction. A failed integrity check records an incident and
 * the replacement proceeds anyway, as for any corrective.
 */
export async function recordReplacement(
  tx: Transaction,
  backend: FiscalBackend,
  input: RecordReplacementInput,
): Promise<{ saleId: SaleId; fiscal: FiscalRecordRef }> {
  await refuseCreditReplacementTarget(tx, input.correctsSaleId);
  const [original] = await tx
    .select({
      locale: sales.locale,
      invoiceLocales: sales.invoiceLocales,
      total: sales.total,
      vatBreakdown: sales.vatBreakdown,
      correctsSaleId: sales.correctsSaleId,
      ...customerColumns,
    })
    .from(sales)
    .where(eq(sales.id, input.correctsSaleId));

  if (original === undefined) {
    throw new AppError("sale.not_found", { saleId: input.correctsSaleId });
  }

  // A fix of the customer's details restates the original; the replacement names the customer
  // as the latest version does, whether or not AEAT accepted that version, and tells the backend
  // of a customer change only when those details differ from the original's.
  const sourceId = await latestVersionOf(tx, input.correctsSaleId);
  const customer = (await tx.select(customerColumns).from(sales).where(eq(sales.id, sourceId)))[0]!;
  const customerChange = (Object.keys(customerColumns) as (keyof typeof customerColumns)[]).some(
    (column) => customer[column] !== original[column],
  );

  const [voided] = await tx
    .select({ saleId: saleVoids.saleId })
    .from(saleVoids)
    .where(eq(saleVoids.saleId, input.correctsSaleId));
  if (voided !== undefined) {
    throw new AppError("sale.voided", { saleId: input.correctsSaleId });
  }

  if (original.correctsSaleId !== null) {
    throw new AppError("sale.correction_not_admitted", { reason: "not_simplified" });
  }

  const series = await requireCorrectiveSeries(
    tx,
    input.seriesId,
    input.nodeId,
    customer.counterpartyTaxId === null ? "corrective" : "full_corrective",
  );

  const authorization =
    "managementSessionId" in input.authz
      ? await authorizeManager(tx, {
          managementSessionId: input.authz.managementSessionId,
          permission: "sale.rectify",
        })
      : await authorize(tx, {
          sessionId: input.authz.sessionId,
          permission: "sale.rectify",
          override: input.authz.override,
        });

  if ((await replacementOrSelf(tx, input.correctsSaleId)) !== input.correctsSaleId) {
    throw new AppError("sale.replacement_not_first", { saleId: input.correctsSaleId });
  }

  const lines = await tx
    .select()
    .from(saleLines)
    .where(eq(saleLines.saleId, input.correctsSaleId))
    .orderBy(saleLines.lineNo);

  const verification = await backend.checkIntegrity(tx, input.nodeId);
  const pending: Array<{ error: AppError; severity: IncidentSeverity }> = [];
  if (verification.issues.length > 0) {
    pending.push({
      error: new AppError("chain.verification_failed", {
        deviceId: input.origin.deviceId,
        issues: verification.issues.map((issue) => ({
          issueCode: issue.code,
          recordId: issue.recordId ?? null,
          issueParams: issue.params,
        })),
      }),
      severity: "error",
    });
  }

  const now = input.clock.now();
  if (now.warning) {
    pending.push({ error: now.warning, severity: "warning" });
  }

  const counterparty = storedCounterparty(customer);
  // The replacement is a new invoice issued today, so it names the business's address as it is now.
  const taxpayerDomicile = counterparty === null ? null : await requireTaxpayerDomicile(tx);

  const invoiceNumber = await allocateInvoiceNumber(tx, input.seriesId);

  const saleId = await insertSale(tx, {
    source: input.origin.source,
    deviceId: input.origin.deviceId,
    nodeId: input.nodeId,
    seriesId: input.seriesId,
    vatBreakdown: original.vatBreakdown,
    invoiceNumber,
    issuedAt: now.instant.toISOString(),
    issuedOffsetMinutes: now.offsetMinutes,
    total: original.total,
    locale: original.locale,
    invoiceLocales: original.invoiceLocales,
    fiscalBackend: backend.id,
    fiscalState: "recorded",
    correctsSaleId: input.correctsSaleId,
    replacesOriginal: true,
    correctionReason: "other",
    supplyDay: input.operationDate ?? null,
    counterpartyTaxId: customer.counterpartyTaxId,
    counterpartyLegalName: customer.counterpartyLegalName,
    counterpartyCountryCode: customer.counterpartyCountryCode,
    counterpartyIdentifierType: customer.counterpartyIdentifierType,
    counterpartyIdentifierCountryCode: customer.counterpartyIdentifierCountryCode,
    counterpartyAddress: customer.counterpartyAddress,
    taxpayerDomicile,
    authorizedBy: authorization.authorizedBy,
  });

  for (const incident of pending) {
    await recordIncident(tx, {
      origin: input.origin,
      saleId,
      detectedAt: now.instant,
      ...incident,
    });
  }

  const copiedId = new Map(lines.map((line) => [line.id, newId()]));
  await insertInChunks(
    tx,
    saleLines,
    lines.map((line) => ({
      ...line,
      id: copiedId.get(line.id)!,
      saleId,
      parentLineId: line.parentLineId === null ? null : (copiedId.get(line.parentLineId) ?? null),
      correctsLineId: null,
    })),
  );

  const descriptionOfOperation = input.operationDescription;

  const fiscal = await backend.recordCorrection(
    tx,
    {
      origin: input.origin,
      nodeId: input.nodeId,
      saleId,
      seriesId: input.seriesId,
      seriesCode: series.code,
      invoiceNumber,
      issuedAt: now.instant,
      offsetMinutes: now.offsetMinutes,
      descriptionOfOperation,
      total: centsToDecimal(original.total),
      vatBreakdown: original.vatBreakdown.map((group) => ({
        rate: decimal(group.rate),
        base: decimal(group.base),
        tax: decimal(group.tax),
      })),
      counterparty,
    },
    {
      correctsSaleId: input.correctsSaleId,
      reason: "other",
      replaces: true,
      ...(customerChange && { customerChange: true as const }),
      ...(input.operationDate === undefined ? {} : { operationDate: input.operationDate }),
    },
  );

  return { saleId, fiscal };
}
