/** Refusals of recording on this receipt, worded as the view words its own filing refusal. */
export const FILING_REFUSALS = new Set([
  "sale.correction_not_admitted",
  "sale.correction_history_unusable",
  "invoice_correction.chain_unsound",
]);

/** Refusals saying the shown correction is out of date: it is read again, so the right step shows. */
export const REREAD_AFTER = new Set([
  "bill.refund_confirmed",
  "give_back.changed",
  "invoice_correction.split_changed",
  "invoice_correction.still_correctable",
  "invoice_correction.nothing_back",
  "tender.refunded_elsewhere",
  ...FILING_REFUSALS,
]);
