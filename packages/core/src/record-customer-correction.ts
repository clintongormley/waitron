// Side-effect only: registers this package's error codes (./errors.ts).
import "./errors.js";
import { and, eq, isNull, sql } from "drizzle-orm";
import { allocateInvoiceNumber, correctivesOf, saleVoids, sales } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { AppError, centsToDecimal, decimalToCents, localCalendarDate } from "@waitron/shared";
import type { NodeId, SaleId, SaleOrigin, SeriesId } from "@waitron/shared";
import type { Counterparty, FiscalBackend, FiscalRecordRef, TrustedClock } from "@waitron/fiscal";
import { authorize, authorizeManager, type AuthzInput } from "@waitron/identity";
import { insertSale } from "./insert-sale.js";
import { recordIncident } from "./incidents.js";
import type { IncidentSeverity } from "./incidents.js";
import { requireCorrectiveSeries } from "./corrective-series.js";
import {
  refuseCorrectiveTarget,
  refuseCreditCorrection,
  requireFullInvoiceCorrection,
  requireTaxpayerDomicile,
} from "./correction-eligibility.js";
import { readCorrectionAdmission } from "./correction-history.js";
import { correctionTargetFor, earlierCorrectionsOf, latestVersionOf } from "./correction-target.js";
import { latestVersionFigures, type Figures } from "./restatement-figures.js";
import {
  checkedCounterparty,
  requireRecipientAddress,
  storedCounterparty,
} from "./counterparty.js";
import { sameCustomer } from "./same-customer.js";

export interface RecordCustomerCorrectionInput {
  origin: SaleOrigin;
  operationDescription: string;
  /** The node that issues the corrective and whose chain it extends. */
  nodeId: NodeId;
  /** This node's live `full_corrective` series. */
  seriesId: SeriesId;
  /** The full invoice whose customer's details are corrected, read as `correctionTargetFor` reads it. */
  correctsSaleId: SaleId;
  /** The customer with corrected details; `sameCustomer` with the one the latest version names. */
  counterparty: Counterparty;
  /** The customer's postal address, which may be all that changes. */
  recipientAddress: string;
  /** Checked against permission `sale.rectify`; the authorizer is recorded on the sale. */
  authz: AuthzInput | { managementSessionId: string };
  clock: TrustedClock;
}

/**
 * Corrects the customer's details on a full invoice by restating its latest version: a
 * `full_corrective` sale changing nothing (total zero, no lines, no VAT split) that names the
 * customer as corrected and files the latest version's figures as both replaced and restated.
 *
 * The invoice corrected is `correctionTargetFor`'s: a replaced invoice's replacement, as for every
 * other corrective. Refused before a number is allocated, in this order: a credit or a credit's
 * replacement (`sale.correction_not_admitted`, `credit`); an unknown sale (`sale.not_found`); a
 * voided invoice (`sale.voided`); one the regime does not admit a correction of, as it answers for
 * an F3, and under Veri*Factu for a corrective other than a replacement
 * (`sale.correction_not_admitted` with its reason); the series; the authorization; an invoice
 * naming nobody (`sale.correction_unsupported`); a corrective other than a replacement
 * (`sale.correction_not_admitted`, `not_simplified`); corrections that do not add up to the latest
 * version's figures (`sale.correction_history_unusable`); one standing at zero
 * (`sale.correction_unsupported`); another customer (`sale.customer_different`); an invoice
 * holding a correction by differences (`sale.customer_fix_after_difference`); then the customer,
 * their address, details the latest version already names as the corrective would store them
 * (`sale.customer_unchanged`) and the business's registered address. A failed
 * integrity check records an incident and the correction proceeds anyway.
 */
export async function recordCustomerCorrection(
  tx: Transaction,
  backend: FiscalBackend,
  input: RecordCustomerCorrectionInput,
): Promise<{ saleId: SaleId; fiscal: FiscalRecordRef }> {
  await refuseCreditCorrection(tx, input.correctsSaleId);
  const targetId = await correctionTargetFor(tx, input.correctsSaleId);
  const [target] = await tx
    .select({
      locale: sales.locale,
      invoiceLocales: sales.invoiceLocales,
      total: sales.total,
      vatBreakdown: sales.vatBreakdown,
      counterpartyTaxId: sales.counterpartyTaxId,
      correctsSaleId: sales.correctsSaleId,
      replacesOriginal: sales.replacesOriginal,
      supplyDay: sales.supplyDay,
      issuedAt: sales.issuedAt,
      issuedOffsetMinutes: sales.issuedOffsetMinutes,
    })
    .from(sales)
    .where(eq(sales.id, targetId));
  if (target === undefined) {
    throw new AppError("sale.not_found", { saleId: targetId });
  }
  const [voided] = await tx
    .select({ saleId: saleVoids.saleId })
    .from(saleVoids)
    .where(eq(saleVoids.saleId, targetId));
  if (voided !== undefined) {
    throw new AppError("sale.voided", { saleId: targetId });
  }
  const admission = await readCorrectionAdmission(tx, backend, targetId, input.nodeId);
  if (!admission.eligible) {
    throw new AppError("sale.correction_not_admitted", { reason: admission.reason });
  }
  const series = await requireCorrectiveSeries(tx, input.seriesId, input.nodeId, "full_corrective");
  // Before the invoice's customer or figures are checked, so a session that may not correct cannot
  // learn whether the invoice names a customer, or whether a tax number is its customer's.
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
  requireFullInvoiceCorrection(target.counterpartyTaxId, targetId);
  refuseCorrectiveTarget(target);

  const { latestId, figures, latest } = await requireCustomerCorrectable(
    tx,
    targetId,
    input.counterparty,
  );

  const counterparty = checkedCounterparty(backend, input.counterparty);
  requireRecipientAddress(input.recipientAddress);
  const customer = {
    counterpartyTaxId: counterparty.taxId,
    counterpartyLegalName: counterparty.legalName,
    counterpartyCountryCode: counterparty.countryCode,
    counterpartyIdentifierType: counterparty.identifierType ?? null,
    counterpartyIdentifierCountryCode: counterparty.identifierCountryCode ?? null,
    counterpartyAddress: input.recipientAddress,
  };
  // Compared as the insert below stores them, so a fix that changes nothing takes no number.
  if (
    (Object.keys(customer) as (keyof typeof customer)[]).every(
      (key) => customer[key] === latest[key],
    )
  ) {
    throw new AppError("sale.customer_unchanged", { saleId: targetId });
  }
  const taxpayerDomicile = await requireTaxpayerDomicile(tx);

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

  const operationDay =
    target.supplyDay ?? localCalendarDate(new Date(target.issuedAt), target.issuedOffsetMinutes);
  const supplyDay =
    operationDay < localCalendarDate(now.instant, now.offsetMinutes) ? operationDay : null;

  const invoiceNumber = await allocateInvoiceNumber(tx, input.seriesId);

  const saleId = await insertSale(tx, {
    source: input.origin.source,
    deviceId: input.origin.deviceId,
    nodeId: input.nodeId,
    seriesId: input.seriesId,
    vatBreakdown: [],
    invoiceNumber,
    issuedAt: now.instant.toISOString(),
    issuedOffsetMinutes: now.offsetMinutes,
    total: 0,
    locale: target.locale,
    invoiceLocales: target.invoiceLocales,
    fiscalBackend: backend.id,
    fiscalState: "recorded",
    correctsSaleId: targetId,
    correctionReason: "other",
    restatesSaleId: latestId,
    restatedTotal: decimalToCents(figures.total),
    restatedVatBreakdown: figures.vatBreakdown,
    supplyDay,
    ...customer,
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
      descriptionOfOperation: input.operationDescription,
      total: centsToDecimal(0),
      vatBreakdown: [],
      counterparty,
    },
    {
      correctsSaleId: targetId,
      reason: "other",
      rectifiesSaleId: latestId,
      restatement: { replaced: figures, restated: figures },
      customerChange: true,
      ...(supplyDay !== null && { operationDate: supplyDay }),
    },
  );

  return { saleId, fiscal };
}

const customerColumns = {
  counterpartyTaxId: sales.counterpartyTaxId,
  counterpartyLegalName: sales.counterpartyLegalName,
  counterpartyCountryCode: sales.counterpartyCountryCode,
  counterpartyIdentifierType: sales.counterpartyIdentifierType,
  counterpartyIdentifierCountryCode: sales.counterpartyIdentifierCountryCode,
  counterpartyAddress: sales.counterpartyAddress,
};

/** What a customer correction restates: the latest version, its figures and the customer it names. */
export interface CustomerCorrectable {
  latestId: SaleId;
  figures: Figures;
  latest: { [K in keyof typeof customerColumns]: (typeof sales.$inferSelect)[K] };
}

/**
 * The refusals of {@link recordCustomerCorrection} that its invoice's history decides, in its order,
 * for the full invoice `targetId` (`correctionTargetFor`'s answer, existing): corrections that do
 * not add up to the latest version's figures (`sale.correction_history_unusable`); one standing at
 * zero (`sale.correction_unsupported`); with `counterparty`, another customer
 * (`sale.customer_different`); one holding a correction by differences
 * (`sale.customer_fix_after_difference`).
 */
export async function requireCustomerCorrectable(
  tx: Transaction,
  targetId: SaleId,
  counterparty?: Counterparty,
): Promise<CustomerCorrectable> {
  const [target] = await tx
    .select({
      total: sales.total,
      vatBreakdown: sales.vatBreakdown,
      correctsSaleId: sales.correctsSaleId,
      replacesOriginal: sales.replacesOriginal,
    })
    .from(sales)
    .where(eq(sales.id, targetId));
  const latestId = await latestVersionOf(tx, targetId);
  const earlier = await earlierCorrectionsOf(tx, targetId);
  const figures = await latestVersionFigures(tx, latestId, target!, earlier.corrections);
  if (decimalToCents(figures.total) <= 0) {
    throw new AppError("sale.correction_unsupported", { saleId: targetId });
  }
  const [latest] = await tx.select(customerColumns).from(sales).where(eq(sales.id, latestId));
  if (counterparty !== undefined) {
    const latestCustomer = storedCounterparty(latest!);
    if (latestCustomer === null || !sameCustomer(latestCustomer, counterparty)) {
      throw new AppError("sale.customer_different", { saleId: targetId });
    }
  }
  const [byDifferences] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(
      and(
        // A replacement's own correctives and those of the invoice it replaced.
        correctivesOf(
          sql`${sales}`,
          sql`${target!.replacesOriginal ? target!.correctsSaleId : targetId}`,
        ),
        eq(sales.replacesOriginal, false),
        isNull(sales.restatesSaleId),
      ),
    )
    .limit(1);
  if (byDifferences !== undefined) {
    throw new AppError("sale.customer_fix_after_difference", { saleId: targetId });
  }
  return { latestId, figures, latest: latest! };
}
