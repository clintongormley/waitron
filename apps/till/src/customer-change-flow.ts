import { html, nothing, type ReactiveControllerHost } from "lit";
import { CustomerChange } from "./state/customer-change.js";
import "./widgets/customer-change-screen.js";
import type { TillApi } from "./api/client.js";
import type { CustomerChangeOpen } from "./screens/till-receipt-customer-change.js";
import type { CustomerChangeOutcome } from "./api/customer-change-api.js";
import { customerChangeDone, customerChangeParts } from "./state/customer-change-words.js";
import { NO_END_PARTS, type EndLineParts } from "./screens/till-receipt-screen.js";

export interface CustomerChangeFlowDeps {
  host: ReactiveControllerHost;
  api(): Pick<TillApi, "changeCustomer" | "listApprovers">;
  lookupAddress: TillApi["addressLookup"];
  /** The number heading the ticket the screen goes back to. */
  invoiceNumber(): string;
  /** Opens a sale's ticket as Find a bill opens a row; whether the ticket now shows that sale,
   * read afresh. */
  openInvoice(saleId: string): Promise<boolean>;
  /** Hands focus back to the ticket once the screen closes. */
  focusTicket(): void;
  /** Has the ticket's Change customer offer read again. */
  readOffer(): void;
  /** The receipt the ticket shows now: a new object at each opening. */
  receipt(): object | null;
}

/** Change customer over the past invoice Find a bill shows, opened by its `customer-change-open`. */
export class CustomerChangeFlow {
  readonly #deps: CustomerChangeFlowDeps;
  #open: CustomerChange | null = null;
  #done: { receipt: object; line: string; parts: EndLineParts } | null = null;
  /** The receipt the ticket showed when the screen opened. */
  #from: object | null = null;
  /** The end line waiting for the invoice to open again; dropped by a sign-out or a new opening. */
  #pending: { line: string; parts: EndLineParts } | null = null;

  constructor(deps: CustomerChangeFlowDeps) {
    this.#deps = deps;
  }

  start({ saleId, view }: CustomerChangeOpen): void {
    this.#open = new CustomerChange(saleId, view);
    this.#from = this.#deps.receipt();
    this.#done = this.#pending = null;
    this.#deps.host.requestUpdate();
  }

  /** Drops the screen, as a sign-out must. */
  close(): void {
    this.#open = this.#from = null;
    this.#done = this.#pending = null;
    this.#deps.host.requestUpdate();
  }

  /** The end line for the ticket's receipt: on the opening the change made or, when that fails, on
   * the ticket it was made from; "" on any other. */
  lineFor(receipt: object | null): string {
    return this.#done !== null && this.#done.receipt === receipt ? this.#done.line : "";
  }

  /** The document numbers `lineFor` names for the same receipt, and whether it says a send failed. */
  partsFor(receipt: object | null): EndLineParts {
    return this.#done !== null && this.#done.receipt === receipt ? this.#done.parts : NO_END_PARTS;
  }

  #left(open: CustomerChange, outcome?: CustomerChangeOutcome): void {
    if (this.#open !== open) return;
    const from = this.#from;
    this.close();
    if (outcome === undefined) return this.#deps.focusTicket();
    const old = open.view.latestNumber;
    const pending = (this.#pending = {
      line: customerChangeDone(outcome, old),
      parts: customerChangeParts(outcome, old),
    });
    const shown = outcome.kind === "reissued" ? outcome.invoice.saleId : open.saleId;
    void this.#deps.openInvoice(shown).then((opened) => {
      const receipt = this.#deps.receipt();
      // Still the ticket the change was made from, showing what the box held before it.
      const stayed = !opened && receipt !== null && receipt === from;
      if ((opened || stayed) && this.#pending === pending && receipt !== null) {
        this.#done = { receipt, ...pending };
        this.#deps.host.requestUpdate();
      }
      if (stayed) this.#deps.readOffer();
      this.#deps.focusTicket();
    });
  }

  render() {
    const open = this.#open;
    if (open === null) return nothing;
    return html`<till-customer-change-screen
      .change=${open}
      .api=${this.#deps.api()}
      .lookupAddress=${this.#deps.lookupAddress}
      .backLabel=${this.#deps.invoiceNumber()}
      @customer-change-done=${(event: CustomEvent<CustomerChangeOutcome>) =>
        this.#left(open, event.detail)}
      @customer-change-cancel=${() => this.#left(open)}
    ></till-customer-change-screen>`;
  }
}
