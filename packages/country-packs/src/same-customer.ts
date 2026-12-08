import type { RecipientIdentifier } from "@waitron/country";
import { recipientIdentifierResult } from "./registry.js";

/**
 * Whether two customers are one, with only their details to correct (P6): the same identifier
 * type, issuing country and tax number once the country pack has normalised both. Names and the
 * country of residence are details. An identifier the pack refuses matches nothing.
 */
export function sameCustomer(a: RecipientIdentifier, b: RecipientIdentifier): boolean {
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

function identifierOf(customer: RecipientIdentifier) {
  const checked = recipientIdentifierResult({
    taxId: customer.taxId,
    ...(customer.identifierType !== undefined && { identifierType: customer.identifierType }),
    ...(customer.identifierCountryCode !== undefined && {
      identifierCountryCode: customer.identifierCountryCode,
    }),
  });
  return checked.valid ? checked.value : null;
}
