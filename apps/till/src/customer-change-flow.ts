import { html, nothing, type ReactiveControllerHost } from "lit";
import { CustomerChange } from "./state/customer-change.js";
import "./widgets/customer-change-screen.js";
import type { TillApi } from "./api/client.js";
import type { CustomerChangeOpen } from "./widgets/ticket-actions.js";
import type { CustomerChangeOutcome } from "./api/customer-change-api.js";
import { customerChangeDone } from "./state/customer-change-words.js";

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
  /** The receipt the ticket shows now: a new object at each opening. */
  receipt(): object | null;
}

/** Change customer over the past invoice Find a bill shows, opened by its `customer-change-open`. */
export class CustomerChangeFlow {
  readonly #deps: CustomerChangeFlowDeps;
  #open: CustomerChange | null = null;
  #done: { receipt: object; line: string } | null = null;
  /** The end line waiting for the invoice to open again; dropped by a sign-out or a new opening. */
  #pending: { line: string } | null = null;

  constructor(deps: CustomerChangeFlowDeps) {
    this.#deps = deps;
  }

  start({ saleId, view }: CustomerChangeOpen): void {
    this.#open = new CustomerChange(saleId, view);
    this.#done = this.#pending = null;
    this.#deps.host.requestUpdate();
  }

  /** Drops the screen, as a sign-out must. */
  close(): void {
    this.#open = null;
    this.#done = this.#pending = null;
    this.#deps.host.requestUpdate();
  }

  /** The end line for the ticket's receipt: only on the opening the change made, "" on any other. */
  lineFor(receipt: object | null): string {
    return this.#done !== null && this.#done.receipt === receipt ? this.#done.line : "";
  }

  #left(open: CustomerChange, changed: boolean, outcome?: CustomerChangeOutcome | null): void {
    if (this.#open !== open) return;
    this.close();
    if (!changed) return this.#deps.focusTicket();
    const pending = (this.#pending =
      outcome == null ? null : { line: customerChangeDone(outcome, open.view.latestNumber) });
    const shown = outcome?.kind === "reissued" ? outcome.invoice.saleId : open.saleId;
    void this.#deps.openInvoice(shown).then((opened) => {
      const receipt = this.#deps.receipt();
      if (opened && pending !== null && this.#pending === pending && receipt !== null) {
        this.#done = { receipt, line: pending.line };
        this.#deps.host.requestUpdate();
      }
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
        this.#left(open, true, event.detail)}
      @customer-change-cancel=${() => this.#left(open, false)}
    ></till-customer-change-screen>`;
  }
}
