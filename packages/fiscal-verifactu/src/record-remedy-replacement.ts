import "./errors.js";
import { eq } from "drizzle-orm";
import { recordReplacement } from "@waitron/core";
import { readLiveSeriesIdTx, type Transaction } from "@waitron/db";
import type { ModuleRouteContext } from "@waitron/module";
import type { Logger } from "@waitron/server-kit";
import { AppError, isCalendarDate, jobOrigin, localCalendarDate, seriesId } from "@waitron/shared";
import { applyCorrectiveInvoice } from "./record-remedy-corrective.js";
import { FULL_INVOICE_REPLACEMENT, type RemedyPolicy } from "./record-remedy.js";
import { only, requestCaseRegistroId, text } from "./record-remedy-request.js";
import { verifactuRecords } from "./schema/verifactu-records.js";
import { FISCAL_SLOT, makeVerifactuBackend } from "./slot.js";

function operationDateInvalid(): never {
  throw new AppError("fiscal.operation_date_invalid", { field: "operationDate" });
}

function operationDateOf(value: unknown): string {
  if (typeof value !== "string" || !isCalendarDate(value)) operationDateInvalid();
  return value;
}

/**
 * Runs a host seat in a savepoint, so a throw undoes only what the seat wrote, never the filing.
 * Only the seat's own error is contained, as in the server's `withRecoverableWrite`: any other
 * error leaving the savepoint escapes.
 */
async function hostSeat<T>(
  tx: Transaction,
  seat: () => Promise<T>,
  failed: (error: unknown) => T,
): Promise<T> {
  let thrown: { error: unknown } | undefined;
  try {
    return await tx.transaction(async () => {
      try {
        return await seat();
      } catch (error) {
        thrown = { error };
        throw error;
      }
    });
  } catch (error) {
    if (thrown === undefined || error !== thrown.error) throw error;
    return failed(error);
  }
}

const errorCode = (error: unknown) => (error instanceof AppError ? error.code : null);

/**
 * Puts right an invoice AEAT refused for a future issue date (`1112`) with a replacement corrective
 * carrying the day the sale really happened: an R5 "S" for a simplified invoice (F2), and, only
 * where the policy carries `FULL_INVOICE_REPLACEMENT`, an R4 "S" naming the same customer for a
 * full invoice (F1).
 */
export async function applyReplacementInvoiceRequest(
  tx: Transaction,
  ctx: Pick<ModuleRouteContext, "db" | "sendReplacement" | "replacementSent">,
  generation: NonNullable<ModuleRouteContext["recordGeneration"]>,
  token: string,
  enabledRemedies: RemedyPolicy,
  raw: Record<string, unknown>,
  log: Logger,
) {
  only(raw, ["kind", "caseRegistroId", "registroId", "actionKey", "reason", "operationDate"]);
  const registroId = text(raw.registroId);
  const actionKey = text(raw.actionKey);
  const reason = text(raw.reason);
  const operationDate = operationDateOf(raw.operationDate);
  const request = {
    caseRegistroId: await requestCaseRegistroId(tx, raw.caseRegistroId, registroId),
    registroId,
    actionKey,
    reason,
  };
  const backend = makeVerifactuBackend({
    db: ctx.db,
    clock: generation.clock,
    environment: generation.environment,
  });
  const sendReplacement = ctx.sendReplacement?.bind(ctx);
  const result = await applyCorrectiveInvoice(tx, {
    managementSessionId: token,
    generation,
    enabledRemedies,
    request,
    remedy: {
      kind: "replacement-invoice",
      action: { operationDate },
      admits: ({ filingCase, target }) =>
        filingCase.cause === "fiscal.registro_rechazado" &&
        filingCase.codigoError === "1112" &&
        (target.tipoFactura === "F2" ||
          (target.tipoFactura === "F1" && enabledRemedies.has(FULL_INVOICE_REPLACEMENT))),
      ...(sendReplacement !== undefined && {
        async afterIssue(tx, { saleId, personId, target }) {
          if (target.tipoFactura !== "F1") return;
          await hostSeat(
            tx,
            () => sendReplacement(tx, { saleId, personId }),
            (error) =>
              log("warn", "fiscal.replacement_send_failed", {
                saleId,
                errorCode: errorCode(error),
              }),
          );
        },
      }),
      async issue(tx, { correctsSaleId, target, clock }) {
        const now = clock.now();
        // The replacement's own issue day, from the reading that dates it.
        const today = localCalendarDate(now.instant, now.offsetMinutes);
        // @waitron/verifactu's FECHA_OPERACION_BEFORE_MINIMUM: not before today twenty years back.
        const earliest = `${String(Number(today.slice(0, 4)) - 20).padStart(4, "0")}${today.slice(4)}`;
        if (
          operationDate > today ||
          operationDate > target.fechaExpedicionFactura ||
          operationDate < earliest
        )
          operationDateInvalid();
        return recordReplacement(tx, backend, {
          origin: jobOrigin("operator_script"),
          operationDescription:
            target.descripcionOperacion ??
            FISCAL_SLOT.venueFields?.defaults?.operationDescription ??
            "",
          nodeId: generation.nodeId,
          seriesId: seriesId(
            await readLiveSeriesIdTx(
              tx,
              generation.nodeId,
              target.tipoFactura === "F2" ? "corrective" : "full_corrective",
            ),
          ),
          correctsSaleId,
          operationDate,
          authz: { managementSessionId: token },
          clock,
        });
      },
    },
  });
  const replacementSent = ctx.replacementSent?.bind(ctx);
  if (replacementSent === undefined) return { ...result, sent: null };
  const [original] = await tx
    .select({ tipoFactura: verifactuRecords.tipoFactura })
    .from(verifactuRecords)
    .where(eq(verifactuRecords.id, registroId));
  const sent =
    original?.tipoFactura === "F1"
      ? await hostSeat(
          tx,
          () => replacementSent(tx, result.saleId),
          (error) => {
            log("warn", "fiscal.replacement_sent_unread", {
              saleId: result.saleId,
              errorCode: errorCode(error),
            });
            return null;
          },
        )
      : null;
  return { ...result, sent };
}
