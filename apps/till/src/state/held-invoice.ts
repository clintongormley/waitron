import type { RecipientIdentifierType } from "@waitron/country";
import type { InvoiceIdentity } from "../api/floor-api.js";
import type { InvoiceDeliveryChoice } from "../api/invoice-delivery-api.js";
import type { InvoiceRecipientDetail } from "../widgets/invoice-details-screen.js";

/** A bill's invoice as this till last read it: a party's bill, the Counter order or Find bill's row. */
export interface StoredInvoice {
  invoiceType?: "F1" | "F2";
  recipient?: {
    taxId: string;
    legalName: string;
    identifierType?: RecipientIdentifierType;
    identifierCountryCode?: string;
  } | null;
  invoiceDelivery?: InvoiceDeliveryChoice;
}

type HeldRecipient = NonNullable<StoredInvoice["recipient"]>;

/** A full invoice this till holds for a bill, its customer as fully as the till read it. */
export interface HeldInvoice<R extends HeldRecipient = HeldRecipient> {
  recipient: R;
  delivery?: InvoiceDeliveryChoice | undefined;
}

/** The choice this till holds for a bill: its unsaved or just-saved choice first, then the stored
 * one as last read. Null is a receipt. Pay draws it and every payment names it as `shownInvoice`. */
export function heldInvoiceOf<R extends HeldRecipient = HeldRecipient>(
  chosen: (Omit<InvoiceRecipientDetail, "recipient"> & { recipient: R }) | undefined,
  stored: (Omit<StoredInvoice, "recipient"> & { recipient?: R | null }) | undefined,
): HeldInvoice<R> | null {
  if (chosen !== undefined) return { recipient: chosen.recipient, delivery: chosen.delivery };
  if (stored?.invoiceType !== "F1" || !stored.recipient) return null;
  return { recipient: stored.recipient, delivery: stored.invoiceDelivery };
}

/** What a payment sends as `shownInvoice`: the full invoice's customer, or null for a receipt. */
export function shownInvoiceOf(held: HeldInvoice | null): InvoiceIdentity | null {
  if (held === null) return null;
  const { taxId, identifierType, identifierCountryCode } = held.recipient;
  return {
    taxId,
    ...(identifierType == null ? {} : { identifierType }),
    ...(identifierCountryCode == null ? {} : { identifierCountryCode }),
  };
}

/** The box's refusal of a payment or print whose `shownInvoice` the bill no longer holds. */
export function isInvoiceChanged(error: unknown): boolean {
  return (error as { code?: unknown } | null | undefined)?.code === "invoice.choice_changed";
}
