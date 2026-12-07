import { recipientIdentifierResult, type RecipientIdentifier } from "@waitron/country-packs";
import { chosenDelivery, correctiveMemory, withCorrective } from "../widgets/corrective-choice.js";
import type { CorrectiveChoice, CorrectiveDelivery } from "../api/give-back-types.js";
import type {
  CustomerChangeApi,
  CustomerChangeOutcome,
  CustomerChangeRequest,
  CustomerChangeView,
} from "../api/customer-change-api.js";
import type { ReadOptions } from "../api/till-request.js";
import { definitelyRefused } from "./write-answer.js";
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

/** One opening of Change customer: what the read answered, the way staff chose for the document
 * the press sends (the corrective invoice, or a move's new invoice), and the submission id every
 * press of this opening reuses. */
export class CustomerChange {
  readonly submissionId = crypto.randomUUID();
  chosen: CorrectiveDelivery | null = null;
  /** Whose PIN approves the next press; never kept past this opening. */
  override: { personId: string; pin: string } | null = null;
  readonly memory = correctiveMemory();
  /** Presses sent under {@link submissionId} that got no answer: the box may have filed any one. */
  readonly #unanswered = new Map<string, Omit<CustomerChangeRequest, "override">>();
  constructor(
    readonly saleId: string,
    readonly view: CustomerChangeView,
  ) {}

  get oldName(): string {
    return this.view.customer?.legalName ?? "";
  }

  /** Whether a press naming `typed` moves the invoice to a new one, as the box decides. */
  moves(typed: RecipientIdentifier | null): boolean {
    return this.view.alwaysMoves || typed === null || !sameCustomer(this.view.customer, typed);
  }

  /** What the form offers for the document a press naming `typed` sends. */
  choice(typed: RecipientIdentifier | null): CorrectiveChoice {
    return this.moves(typed) ? this.view.moveDelivery : this.view.delivery;
  }

  /** The press's body. A move's kept default is sent as no way at all, so the box works out the
   * new invoice's way itself and never takes the old customer's address for it. */
  body(recipient: InvoiceRecipient): CustomerChangeRequest {
    const request = {
      submissionId: this.submissionId,
      recipient,
      ...(this.override !== null && { override: this.override }),
    };
    if (!this.moves(recipient)) return withCorrective(request, this.view.delivery, this.chosen);
    const chosen = chosenDelivery(this.view.moveDelivery, this.chosen);
    return chosen === undefined ? request : { ...request, correctiveDelivery: chosen };
  }

  /** Sends the press for `recipient`. The box answers a different press under an id it has filed
   * with `submission.id_reused`, so an earlier press of this opening that got no answer was filed:
   * its answer is asked for again by resending it, which files nothing new. */
  async send(
    api: Pick<CustomerChangeApi, "changeCustomer">,
    recipient: InvoiceRecipient,
    options: ReadOptions,
  ): Promise<CustomerChangeOutcome> {
    const { override, ...pressed } = this.body(recipient);
    const key = JSON.stringify(pressed);
    const withOverride = (body: Omit<CustomerChangeRequest, "override">) => ({
      ...body,
      ...(override !== undefined && { override }),
    });
    try {
      return await api.changeCustomer(this.saleId, withOverride(pressed), options);
    } catch (error) {
      if (!definitelyRefused(error)) this.#unanswered.set(key, pressed);
      if (codeOf(error) !== "submission.id_reused") throw error;
      for (const [earlierKey, earlier] of this.#unanswered) {
        if (earlierKey === key) continue;
        try {
          return await api.changeCustomer(this.saleId, withOverride(earlier), options);
        } catch (again) {
          if (codeOf(again) !== "submission.id_reused") throw again;
        }
      }
      throw error;
    }
  }
}

const codeOf = (error: unknown) => (error as { code?: unknown } | null | undefined)?.code;
