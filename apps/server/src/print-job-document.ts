import type { EscSetting } from "@waitron/printing";
import {
  renderSavedKitchenPrintDocument,
  supportsKitchenPrintDocument,
} from "./kitchen-ticket-document.js";
import { formatPaymentSlip, type PaymentSlipInput } from "./payment-slip.js";

// A change that makes a saved input incompatible needs a new version for its builder.
export type PrintJobDocument = {
  version: 1;
  builder: "payment_slip";
  input: Omit<PaymentSlipInput, "printer">;
};

export function supportsPrintJobDocument(version: unknown, builder: unknown): boolean {
  return (
    supportsKitchenPrintDocument(version, builder) || (version === 1 && builder === "payment_slip")
  );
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
    !supportsPrintJobDocument(value.version, value.builder)
  )
    return undefined;
  if (supportsKitchenPrintDocument(value.version, value.builder))
    return renderSavedKitchenPrintDocument(value, printer);
  const document = value as PrintJobDocument;
  try {
    return formatPaymentSlip({ ...document.input, printer });
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError) return undefined;
    throw error;
  }
}
