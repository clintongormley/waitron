import { sameCustomer, type RecipientIdentifier } from "@waitron/country-packs";
import { chosenDelivery, correctiveMemory, withCorrective } from "../widgets/corrective-choice.js";
import type { CorrectiveChoice, CorrectiveDelivery } from "../api/give-back-types.js";
import type {
  CustomerChangeApi,
  CustomerChangeOutcome,
  CustomerChangeRequest,
  CustomerChangeView,
} from "../api/customer-change-api.js";
import type { WaitingChange } from "../api/full-invoice-reissue-api.js";
import type { ReadOptions } from "../api/till-request.js";
import { definitelyRefused } from "./write-answer.js";
import type { InvoiceRecipient } from "@waitron/ui/src/components/wt-invoice-recipient-fields.js";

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

  /** Who the form opens with: the customer waiting on a reopened bill, else the invoice's. */
  get shown(): InvoiceRecipient | null {
    return this.view.waiting?.customer ?? this.view.customer;
  }

  get oldName(): string {
    return this.view.customer?.legalName ?? "";
  }

  /** Whether a press naming `typed` moves the invoice to a new one, as the box decides. */
  moves(typed: RecipientIdentifier | null): boolean {
    const latest = this.view.customer;
    if (this.view.neverMoves === true) return false;
    return (
      this.view.alwaysMoves || typed === null || latest === null || !sameCustomer(latest, typed)
    );
  }

  /** What the form offers for the document a press naming `typed` sends. */
  choice(typed: RecipientIdentifier | null): CorrectiveChoice {
    return this.view.neverMoves || this.moves(typed) ? this.view.moveDelivery : this.view.delivery;
  }

  /** `chosen` for a press naming `typed`: the old customer's address, filled in by the form rather
   * than typed by staff, is dropped once `typed` is another customer. */
  kept(
    chosen: CorrectiveDelivery | null,
    typed: RecipientIdentifier | null,
  ): CorrectiveDelivery | null {
    const { default: old } = this.view.delivery;
    if (chosen?.medium !== "email" || old?.medium !== "email") return chosen;
    if (chosen.recipient !== old.recipient || chosen.recipient === this.memory.email) return chosen;
    const latest = this.view.customer;
    return typed !== null && latest !== null && sameCustomer(latest, typed) ? chosen : null;
  }

  /** The press's body. A move's kept default is sent as no way at all, so the box works out the
   * new invoice's way itself and never takes the old customer's address; `neverMoves` too. */
  body(recipient: InvoiceRecipient): CustomerChangeRequest {
    const request = {
      submissionId: this.submissionId,
      recipient,
      latestNumber: this.view.latestNumber,
      ...(this.view.reopened && { reopened: true as const }),
      ...(this.override !== null && { override: this.override }),
    };
    const way = this.kept(this.chosen, recipient);
    if (!this.view.neverMoves && !this.moves(recipient))
      return withCorrective(request, this.view.delivery, way);
    const chosen = chosenDelivery(this.view.moveDelivery, way);
    return chosen === undefined ? request : { ...request, correctiveDelivery: chosen };
  }

  /** Sends the press for `recipient`. The box answers a different press under an id it has filed
   * with `submission.id_reused`, so an earlier press of this opening that got no answer was filed:
   * its answer is asked for again by resending it, which files nothing new. */
  async send(
    api: Pick<CustomerChangeApi, "changeCustomer">,
    recipient: InvoiceRecipient,
    options: ReadOptions,
  ): Promise<CustomerChangeOutcome | WaitingChange> {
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
