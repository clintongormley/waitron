import "@waitron/shared";

/** `@waitron/payments-sumup`'s contribution to the shared error registry — SumUp-adapter failures
 * the neutral `payment.*` codes do not cover. */
declare module "@waitron/shared" {
  interface ErrorParams {
    "payment.audit_incomplete": { providerId: string };
    "payment.affiliate_rejected": { paymentRef: string };
    /** The API key acts as several merchant accounts and the connect form named none, so the seat
     * cannot choose one to seal. Carries the pickable list — merchant codes and names are not
     * secrets — so the form offers a picker and re-submits with the chosen `merchantCode`. */
    "payment.provider_merchant_ambiguous": { merchants: { code: string; merchantName: string }[] };
    /** Carry only the provider ID so the refusal leaves out the pairing code and SumUp's raw reply. */
    "payment.pairing_refused": { providerId: string };
  }
}
