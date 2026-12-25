const IGNORED = /[\s.\-\u2010-\u2015\u200b-\u200d\ufeff]/gu;

/** One spelling for the ways a tax number is written, for comparison only. */
export function normaliseInvoiceTaxId(value: string): string {
  const compact = value.replace(IGNORED, "").toUpperCase().replace(/^ES/, "");
  return /^\d{7}[A-Z]$/.test(compact) ? `0${compact}` : compact;
}
