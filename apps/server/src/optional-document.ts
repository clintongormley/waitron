import type { Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";

type SaleDocument =
  | "enqueueSaleReceipt"
  | "enqueueCorrectiveReceipt"
  | "sendFiledCorrective"
  | "readSentCorrective"
  | "sendFiledReplacement"
  | "reserveStagedInvoiceDelivery"
  | "refreshWaitingOriginal"
  | "deliverReissue";

type PaymentSlip = "enqueueRequestedPaymentSlip" | "printSettledPaymentSlip";
const isPaymentSlip = (operation: SaleDocument | PaymentSlip): operation is PaymentSlip =>
  operation === "enqueueRequestedPaymentSlip" || operation === "printSettledPaymentSlip";

/** A payment slip can come before the sale exists, so it names the order. */
export type OptionalDocumentDiagnostic = (
  { operation: SaleDocument; saleId: string } | { operation: PaymentSlip; workingOrderId: string }
) & {
  code: AppError["code"] | "receipt.document_failed";
  field?: "operatorId";
};

export function reportOptionalDocumentFailure(event: OptionalDocumentDiagnostic): void {
  try {
    console.warn("receipt.optional_document_failed", event);
  } catch {
    // Reporting must not turn an omitted optional document into a sale or filing failure.
  }
}

/**
 * Only a body failure whose savepoint was rolled back may be omitted; when the engine ended the
 * transaction the store throws a different error, and that one escapes.
 */
export async function withRecoverableWrite<T, R>(
  tx: Transaction,
  body: () => Promise<T>,
  recover: (error: unknown) => R,
): Promise<T | R> {
  let failure: { error: unknown } | undefined;
  try {
    return await tx.transaction(async () => {
      try {
        return await body();
      } catch (error) {
        failure = { error };
        throw error;
      }
    });
  } catch (error) {
    if (failure === undefined || error !== failure.error) throw error;
    return recover(error);
  }
}

export async function optionalDocument<T>(
  tx: Transaction,
  operation: OptionalDocumentDiagnostic["operation"],
  id: string,
  body: () => Promise<T>,
): Promise<T | undefined> {
  return withRecoverableWrite(tx, body, (error) => {
    reportOptionalDocumentFailure({
      ...(isPaymentSlip(operation) ? { operation, workingOrderId: id } : { operation, saleId: id }),
      code: error instanceof AppError ? error.code : "receipt.document_failed",
      ...(error instanceof AppError &&
      error.code === "management.request_invalid" &&
      error.params.field === "operatorId"
        ? { field: "operatorId" as const }
        : {}),
    });
    return undefined;
  });
}
