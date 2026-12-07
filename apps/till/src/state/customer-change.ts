import { recipientIdentifierResult, type RecipientIdentifier } from "@waitron/country-packs";
import { correctiveMemory, withCorrective } from "../widgets/corrective-choice.js";
import type { CorrectiveDelivery } from "../api/give-back-types.js";
import type { CustomerChangeRequest, CustomerChangeView } from "../api/customer-change-api.js";
import type { InvoiceRecipient } from "../widgets/invoice-details-fields.js";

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

/** Core's `sameCustomer` (`packages/core/src/same-customer.ts`), which the box applies to the
 * press: the same document type, issuing country and tax number once normalised. */
export function sameCustomer(latest: RecipientIdentifier | null, typed: RecipientIdentifier) {
  const left = latest === null ? null : identifierOf(latest);
  const right = identifierOf(typed);
  return (
    left !== null &&
    right !== null &&
    left.taxId === right.taxId &&
    left.identifierType === right.identifierType &&
    left.identifierCountryCode === right.identifierCountryCode
  );
}

/** One opening of Change customer: what the read answered, the way staff chose for the corrective
 * invoice, and the submission id every press of this opening reuses. */
export class CustomerChange {
  readonly submissionId = crypto.randomUUID();
  chosen: CorrectiveDelivery | null = null;
  /** Whose PIN approves the next press; never kept past this opening. */
  override: { personId: string; pin: string } | null = null;
  readonly memory = correctiveMemory();
  constructor(
    readonly saleId: string,
    readonly view: CustomerChangeView,
  ) {}

  get oldName(): string {
    return this.view.customer?.legalName ?? "";
  }

  body(recipient: InvoiceRecipient): CustomerChangeRequest {
    return withCorrective(
      {
        submissionId: this.submissionId,
        recipient,
        ...(this.override !== null && { override: this.override }),
      },
      this.view.delivery,
      this.chosen,
    );
  }
}
