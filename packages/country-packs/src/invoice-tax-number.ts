import { recipientIdentifierResult } from "./registry.js";

const IGNORED = /[\s.\-\u2010-\u2015\u200b-\u200d\ufeff]/gu;
const MAX_TYPED_LENGTH = 64;

/** Search and stored invoice numbers use the same spelling for comparison. */
export function normaliseInvoiceTaxId(value: string): string {
  const compact = value.replace(IGNORED, "").toUpperCase().replace(/^ES/, "");
  return /^\d{7}[A-Z]$/.test(compact) ? `0${compact}` : compact;
}

export function invoiceTaxIdForSearch(raw: string): string | undefined {
  if (raw.length > MAX_TYPED_LENGTH) return undefined;
  // Upper-casing first would turn a long s or a dotless i into an ASCII letter.
  if (!/^[A-Za-z0-9]*$/.test(raw.replace(IGNORED, ""))) return undefined;
  const checked = recipientIdentifierResult({ taxId: normaliseInvoiceTaxId(raw) });
  return checked.valid ? checked.value.taxId : undefined;
}
