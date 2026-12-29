import { withRecoverableWrite, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";

type SaleDocument =
  | "enqueueSaleReceipt"
  | "enqueueAdvanceReceipt"
  | "enqueueCorrectiveReceipt"
  | "emailCorrectiveReceipt"
  | "sendFiledCorrective"
  | "readSentCorrective"
  | "readFilingReceiptPrint"
  | "sendFiledReplacement"
  | "reserveStagedInvoiceDelivery"
  | "refreshWaitingOriginal"
  | "markPossibleCopy"
  | "releaseCollectionNumber"
  | "recordReceiptUndelivered"
  | "enqueueDepartureReceipt"
  | "deliverReissue"
  | "deliverReissueCredit"
  | "deliverOwedEarlier"
  | "printOnVenuePrinter"
  | "emailBookingPayment";

export type OptionalDocumentDiagnostic = {
  operation: SaleDocument;
  saleId: string;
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

export async function optionalDocument<T>(
  tx: Transaction,
  operation: OptionalDocumentDiagnostic["operation"],
  id: string,
  body: () => Promise<T>,
): Promise<T | undefined> {
  return withRecoverableWrite(tx, body, (error) => {
    reportOptionalDocumentFailure({
      operation,
      saleId: id,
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
