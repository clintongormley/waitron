import "./errors.js";
import { and, eq, sql } from "drizzle-orm";
import { recordCorrection, replacementOrSelf, type RecordCorrectionInput } from "@waitron/core";
import { sales, type Transaction } from "@waitron/db";
import { prepareIssueClock, type FiscalRecordRef, type TrustedClock } from "@waitron/fiscal";
import type { ModuleRouteContext } from "@waitron/module";
import { canonicalJson } from "@waitron/recovery-pack";
import { AppError, saleId, type NodeId, type SaleId } from "@waitron/shared";
import type { VerifactuBackend } from "./backend.js";
import { receiptAndInvoiceHeld } from "./receipt-and-invoice-held.js";
import { refuseReopenedBillOf } from "./reopened-bill-refusal.js";
import { caseEventByActionKey, findFilingCase, recordCaseEvent } from "./filing-cases.js";
import { admitRecordRemedy, isInHistory, type RemedyPolicy } from "./record-remedy.js";
import { verifactuRecords } from "./schema/verifactu-records.js";

export interface InvoiceRemedyRequest {
  caseRegistroId: string;
  registroId: string;
  actionKey: string;
  reason: string;
}

/** A remedy that issues a new invoice for a case's record; `applyCorrectiveInvoice` makes the checks
 * every such remedy shares, saves the decision and records the case event. */
export interface InvoiceRemedy {
  kind: "corrective-invoice" | "replacement-invoice" | "repeat-correction";
  /** The request's own facts, saved with its case fields as the decision a repeat must match. */
  action: Record<string, unknown>;
  /** This remedy's own checks of the case, its latest delivery and its record. */
  admits?: (facts: {
    filingCase: NonNullable<Awaited<ReturnType<typeof findFilingCase>>>;
    target: typeof verifactuRecords.$inferSelect;
  }) => boolean;
  issue: (
    tx: Transaction,
    facts: {
      correctsSaleId: SaleId;
      target: typeof verifactuRecords.$inferSelect;
      clock: TrustedClock;
    },
  ) => Promise<{ saleId: string; fiscal: FiscalRecordRef }>;
  /** Runs only when this request issued the invoice, never on a repeat answered from the saved
   * decision. */
  afterIssue?: (
    tx: Transaction,
    facts: {
      saleId: string;
      personId: string | null;
      target: typeof verifactuRecords.$inferSelect;
    },
  ) => Promise<void>;
}

export function correctiveRemedy(
  correction: Omit<RecordCorrectionInput, "nodeId" | "correctsSaleId" | "clock" | "authz">,
  input: { managementSessionId: string; nodeId: NodeId; backend: VerifactuBackend },
): InvoiceRemedy {
  return {
    kind: "corrective-invoice",
    action: {
      correction: {
        ...correction,
        wholeInvoice: correction.wholeInvoice === true,
      },
    },
    issue: (tx, { correctsSaleId, clock }) =>
      recordCorrection(tx, input.backend, {
        ...correction,
        nodeId: input.nodeId,
        correctsSaleId,
        authz: { managementSessionId: input.managementSessionId },
        clock,
      }),
  };
}

export async function applyCorrectiveInvoice(
  tx: Transaction,
  /** `managementSessionId`: a signed-in holder of `fiscal.remedy`. `personId`: nobody is signed in,
   * and the remedy only repeats what this person, or nobody at the day close, authorised
   * (`reissueRefusedCorrection`). */
  input: (
    { managementSessionId: string; enabledRemedies: RemedyPolicy } | { personId: string | null }
  ) & {
    generation: Omit<NonNullable<ModuleRouteContext["recordGeneration"]>, "requireClockConfirmed">;
    request: InvoiceRemedyRequest;
    remedy: InvoiceRemedy;
  },
): Promise<{ saleId: string; registroId: string; actionKey: string }> {
  const { request, generation, remedy } = input;
  const personId =
    "personId" in input
      ? input.personId
      : await admitRecordRemedy(tx, input.managementSessionId, remedy.kind, input.enabledRemedies);
  if (
    [request.caseRegistroId, request.registroId, request.actionKey, request.reason].some(
      (value) => value.trim() === "",
    )
  )
    throw new AppError("fiscal.remedy_request_invalid", {});
  generation.requireWritable();
  const [target] = await tx
    .select()
    .from(verifactuRecords)
    .where(eq(verifactuRecords.id, request.registroId));
  if (
    target === undefined ||
    !(await isInHistory(tx, generation.nodeId, target.nodeId)) ||
    target.entorno !== generation.environment ||
    target.tipoRegistro !== "alta"
  )
    throw new AppError("fiscal.remedy_invalid", { registroId: request.registroId });
  const action = canonicalJson(
    JSON.parse(JSON.stringify({ kind: remedy.kind, ...request, ...remedy.action })) as unknown,
  );
  const stored = await caseEventByActionKey(tx, request.actionKey);
  if (stored !== undefined) {
    if (
      stored.registroId !== request.caseRegistroId ||
      stored.personId !== personId ||
      stored.kind !== "resolved" ||
      stored.action !== action ||
      stored.remedyRegistroId === null
    )
      throw new AppError("filing_case.action_mismatch", {
        caseRegistroId: request.caseRegistroId,
        actionKey: request.actionKey,
      });
    const [remedyRecord] = await tx
      .select({ saleId: verifactuRecords.saleId })
      .from(verifactuRecords)
      .where(eq(verifactuRecords.id, stored.remedyRegistroId));
    if (remedyRecord === undefined)
      throw new AppError("fiscal.remedy_invalid", { registroId: request.registroId });
    return {
      saleId: remedyRecord.saleId,
      registroId: stored.remedyRegistroId,
      actionKey: stored.actionKey,
    };
  }
  const filingCase = await findFilingCase(tx, request.caseRegistroId);
  const [replacement] = await tx
    .select({ id: verifactuRecords.id })
    .from(verifactuRecords)
    .where(eq(verifactuRecords.correctsRegistroId, request.registroId));
  const [cancellation] = await tx
    .select({ id: verifactuRecords.id })
    .from(verifactuRecords)
    .where(
      and(
        eq(verifactuRecords.tipoRegistro, "anulacion"),
        eq(verifactuRecords.idEmisorFactura, target.idEmisorFactura),
        eq(verifactuRecords.numSerieFactura, target.numSerieFactura),
        eq(verifactuRecords.fechaExpedicionFactura, target.fechaExpedicionFactura),
      ),
    );
  if (
    filingCase?.registroId !== request.registroId ||
    !(
      (filingCase.cause === "fiscal.aceptado_con_errores" &&
        filingCase.estado === "aceptado_con_errores") ||
      (filingCase.cause === "fiscal.registro_rechazado" && filingCase.estado === "rechazado")
    ) ||
    filingCase.codigoError === null ||
    filingCase.codigoError === "3000" ||
    filingCase.evidence.codigo === null ||
    String(filingCase.evidence.codigo) !== filingCase.codigoError ||
    replacement !== undefined ||
    cancellation !== undefined ||
    (remedy.admits !== undefined && !remedy.admits({ filingCase, target }))
  )
    throw new AppError("fiscal.remedy_invalid", { registroId: request.registroId });
  const correctsSaleId = saleId(target.saleId);
  const [sale] = await tx
    .select({
      creditsSaleId: sales.creditsSaleId,
      held: sql<boolean>`case when ${sales.creditsSaleId} is not null
        then ${receiptAndInvoiceHeld(correctsSaleId)} else 0 end`.mapWith(Boolean),
    })
    .from(sales)
    .where(eq(sales.id, correctsSaleId));
  // A receipt's credit is only ever replaced, and only once AEAT holds both the receipt and the
  // full invoice made with it: replacing it sooner would leave AEAT counting the sale zero.
  if (
    (sale?.creditsSaleId != null && !(remedy.kind === "replacement-invoice" && sale.held)) ||
    (await replacementOrSelf(tx, correctsSaleId)) !== correctsSaleId
  )
    throw new AppError("fiscal.remedy_invalid", { registroId: request.registroId });
  await refuseReopenedBillOf(tx, correctsSaleId);
  const clock = await prepareIssueClock(tx, { nodeId: generation.nodeId }, generation.clock);
  const result = await remedy.issue(tx, { correctsSaleId, target, clock });
  const [appended] = await tx
    .select()
    .from(verifactuRecords)
    .where(eq(verifactuRecords.id, result.fiscal.recordId));
  if (
    appended === undefined ||
    appended.entorno !== generation.environment ||
    appended.nodeId !== generation.nodeId
  )
    throw new AppError("fiscal.remedy_invalid", { registroId: request.registroId });
  const event = await recordCaseEvent(tx, {
    caseRegistroId: request.caseRegistroId,
    actionKey: request.actionKey,
    kind: "resolved",
    personId,
    action,
    remedyRegistroId: result.fiscal.recordId,
    now: result.fiscal.issuedAt,
  });
  await remedy.afterIssue?.(tx, { saleId: result.saleId, personId, target });
  return { saleId: result.saleId, registroId: result.fiscal.recordId, actionKey: event.actionKey };
}
