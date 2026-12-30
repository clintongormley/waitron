import { AppError } from "@waitron/shared";
import {
  formatMovedSlip,
  formatPartyNameChangeSlip,
  formatKitchenNoteChangeSlip,
  type MovedSlip,
  type PartyNameChangeSlip,
  type KitchenNoteChangeSlip,
} from "./kitchen-ticket.js";
import { formatOrderNumberSlip } from "./order-number-slip.js";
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
  | { version: 1; builder: "tender_refund"; input: TenderRefundAcknowledgment; language: string }
  | { version: 1; builder: "moved_slip"; input: MovedSlip; timeZone: string }
  | { version: 1; builder: "party_name"; input: PartyNameChangeSlip; timeZone: string }
  | { version: 1; builder: "kitchen_note"; input: KitchenNoteChangeSlip; timeZone: string }
  | {
      version: 1;
      builder: "collection_ticket";
      input: Parameters<typeof formatOrderNumberSlip>[0];
    };

function supportsRollDocument(version: unknown, builder: unknown): boolean {
  return (
    version === 1 &&
    (builder === "payment_slip" ||
      builder === "category_sales" ||
      builder === "tender_refund" ||
      builder === "moved_slip" ||
      builder === "party_name" ||
      builder === "kitchen_note" ||
      builder === "collection_ticket")
  );
}

export function supportsPrintJobDocument(version: unknown, builder: unknown): boolean {
  return supportsKitchenPrintDocument(version, builder) || supportsRollDocument(version, builder);
}

export function renderSavedPrintJobDocument(
  value: unknown,
  printer: EscSetting,
  copyTime?: Date,
): Uint8Array | undefined {
  if (
    typeof value !== "object" ||
    value === null ||
    !("version" in value) ||
    !("builder" in value) ||
    !supportsRollDocument(value.version, value.builder)
  )
    return renderSavedKitchenPrintDocument(value, printer, copyTime);
  const document = value as PrintJobDocument;
  try {
    const { builder, input } = document;
    switch (builder) {
      case "payment_slip":
        if (
          typeof input.invoiceLocale !== "string" ||
          !Number.isInteger(input.orderNumber) ||
          typeof input.amount !== "string" ||
          typeof input.charged !== "string" ||
          typeof input.tip !== "string"
        )
          return undefined;
        return formatPaymentSlip({ ...input, printer });
      case "category_sales":
        if (
          typeof input.from !== "string" ||
          typeof input.to !== "string" ||
          typeof input.extrasIntoDish !== "boolean"
        )
          return undefined;
        return formatCategorySalesPage({ ...input, printer });
      case "tender_refund":
        if (
          (typeof input.method !== "string" && input.method !== null) ||
          typeof (input.parent === "sale" ? input.invoiceNumber : input.paymentReference) !==
            "string"
        )
          return undefined;
        return formatTenderRefundAcknowledgment(input, document.language, printer);
      case "collection_ticket":
        return Number.isInteger(input.orderNumber) && typeof input.language === "string"
          ? formatOrderNumberSlip(input, printer)
          : undefined;
      case "moved_slip":
        return typeof document.timeZone === "string" && typeof input.fromNumber === "string"
          ? formatMovedSlip(input, printer, document.timeZone)
          : undefined;
      case "party_name":
        return typeof document.timeZone === "string" && "before" in input && "after" in input
          ? formatPartyNameChangeSlip(input, printer, document.timeZone)
          : undefined;
      case "kitchen_note":
        return typeof document.timeZone === "string" && typeof input.orderNumber === "string"
          ? formatKitchenNoteChangeSlip(input, printer, document.timeZone)
          : undefined;
    }
  } catch (error) {
    if (
      error instanceof TypeError ||
      error instanceof RangeError ||
      (error instanceof AppError && error.code === "shared.invalid_decimal")
    )
      return undefined;
    throw error;
  }
}
