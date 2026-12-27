export const OVERPAID_REFUND_REASON = { en: "Overpaid", es: "Pagado de más" } as const;

/** The reason stored with a refund of money over the bill, in the box's language. */
export const overpaidRefundReason = (locale: string): string =>
  OVERPAID_REFUND_REASON[locale.startsWith("es") ? "es" : "en"];
