import { formatCategorySalesPage, type CategorySalesPageInput } from "./category-sales-page.js";
import { formatTenderRefundAcknowledgment } from "./tender-refund-receipt.js";
import type { TenderRefundAcknowledgment } from "./tender-refund-types.js";
import type { EscSetting } from "@waitron/printing";
import {
  renderSavedKitchenPrintDocument,
  supportsKitchenPrintDocument,
} from "./kitchen-ticket-document.js";
import { formatPaymentSlip, type PaymentSlipInput } from "./payment-slip.js";

// A change that makes a saved input incompatible needs a new version for its builder.
export type PrintJobDocument =
  | { version: 1; builder: "payment_slip"; input: Omit<PaymentSlipInput, "printer"> }
  | { version: 1; builder: "category_sales"; input: Omit<CategorySalesPageInput, "printer"> }
  | { version: 1; builder: "tender_refund"; input: TenderRefundAcknowledgment; language: string };

function supportsRollDocument(version: unknown, builder: unknown): boolean {
  return (
    version === 1 &&
    (builder === "payment_slip" || builder === "category_sales" || builder === "tender_refund")
  );
}

export function supportsPrintJobDocument(version: unknown, builder: unknown): boolean {
  return supportsKitchenPrintDocument(version, builder) || supportsRollDocument(version, builder);
}

export function renderSavedPrintJobDocument(
  value: unknown,
  printer: EscSetting,
): Uint8Array | undefined {
  if (
    typeof value !== "object" ||
    value === null ||
    !("version" in value) ||
    !("builder" in value) ||
    !supportsRollDocument(value.version, value.builder)
  )
    return renderSavedKitchenPrintDocument(value, printer);
  const document = value as PrintJobDocument;
  try {
    switch (document.builder) {
      case "payment_slip":
        return formatPaymentSlip({ ...document.input, printer });
      case "category_sales":
        return formatCategorySalesPage({ ...document.input, printer });
      case "tender_refund":
        return formatTenderRefundAcknowledgment(document.input, document.language, printer);
    }
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError) return undefined;
    throw error;
  }
}
