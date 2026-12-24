import "./errors.js";
import { eq } from "drizzle-orm";
import { recordCorrection, type RecordCorrectionInput } from "@waitron/core";
import { readLiveSeriesIdTx, sales } from "@waitron/db";
import { AppError, jobOrigin, saleId, seriesId, type NodeId } from "@waitron/shared";
import type { VerifactuBackend } from "./backend.js";
import { FUTURE_DATE_REFUSAL } from "./drain.js";
import type { InvoiceRemedy } from "./record-remedy-corrective.js";
import { refuseReopenedBillOf } from "./reopened-bill-refusal.js";

/** Issues again, dated now, a correction AEAT refused for a future date (`1112`). */
export function repeatRemedy(
  backend: VerifactuBackend,
  nodeId: NodeId,
  authz: RecordCorrectionInput["authz"],
): InvoiceRemedy {
  return {
    kind: "repeat-correction",
    action: {},
    admits: ({ filingCase }) => filingCase.codigoError === String(FUTURE_DATE_REFUSAL),
    async issue(tx, { correctsSaleId: repeats, target, clock }) {
      const [refused] = await tx.select().from(sales).where(eq(sales.id, repeats));
      if (refused!.correctsSaleId === null || refused!.replacesOriginal)
        throw new AppError("fiscal.remedy_invalid", { registroId: target.id });
      // A reopened bill's close corrects the version it was reopened from, which a repeat replaces.
      await refuseReopenedBillOf(tx, refused!.correctsSaleId);
      const fullInvoice = refused!.counterpartyTaxId !== null;
      return recordCorrection(tx, backend, {
        origin: jobOrigin("operator_script"),
        operationDescription: target.descripcionOperacion ?? "",
        nodeId,
        seriesId: seriesId(
          await readLiveSeriesIdTx(tx, nodeId, fullInvoice ? "full_corrective" : "corrective"),
        ),
        correctsSaleId: saleId(refused!.correctsSaleId),
        repeats,
        reason: refused!.correctionReason!,
        ...(fullInvoice && { fullInvoice: true as const }),
        total: "0.00",
        lines: [],
        authz,
        clock,
      });
    },
  };
}
