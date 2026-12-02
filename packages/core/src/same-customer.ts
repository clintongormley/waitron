import { recipientIdentifierResult } from "@waitron/country-packs";
import type { Counterparty } from "@waitron/fiscal";

/**
 * Whether two customers are one, with only their details to correct (P6): the same identifier
 * type, issuing country and tax number once the country pack has normalised both. Names and the
 * country of residence are details. An identifier the pack refuses matches nothing.
 */
export function sameCustomer(a: Counterparty, b: Counterparty): boolean {
  const left = identifierOf(a);
  const right = identifierOf(b);
  return (
    left !== null &&
    right !== null &&
    left.taxId === right.taxId &&
    left.identifierType === right.identifierType &&
    left.identifierCountryCode === right.identifierCountryCode
  );
}

function identifierOf(customer: Counterparty) {
  const checked = recipientIdentifierResult({
    taxId: customer.taxId,
    ...(customer.identifierType !== undefined && { identifierType: customer.identifierType }),
    ...(customer.identifierCountryCode !== undefined && {
      identifierCountryCode: customer.identifierCountryCode,
    }),
  });
  return checked.valid ? checked.value : null;
}
