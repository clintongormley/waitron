import { html, nothing, type ReactiveControllerHost } from "lit";
import { CustomerChange } from "./state/customer-change.js";
import "./widgets/customer-change-screen.js";
import type { TillApi } from "./api/client.js";
import type { CustomerChangeOpen } from "./widgets/ticket-actions.js";

export interface CustomerChangeFlowDeps {
  host: ReactiveControllerHost;
  api(): Pick<TillApi, "changeCustomer">;
  lookupAddress: TillApi["addressLookup"];
  /** The number heading the ticket the screen goes back to. */
  invoiceNumber(): string;
  /** Opens a sale's ticket as Find a bill opens a row. */
  openInvoice(saleId: string): Promise<void>;
  /** Hands focus back to the ticket once the screen closes. */
  focusTicket(): void;
}

/** Change customer over the past invoice Find a bill shows, opened by its `customer-change-open`. */
export class CustomerChangeFlow {
  readonly #deps: CustomerChangeFlowDeps;
  #open: CustomerChange | null = null;

  constructor(deps: CustomerChangeFlowDeps) {
    this.#deps = deps;
  }

  start({ saleId, view }: CustomerChangeOpen): void {
    this.#open = new CustomerChange(saleId, view);
    this.#deps.host.requestUpdate();
  }

  /** Drops the screen, as a sign-out must. */
  close(): void {
    this.#open = null;
    this.#deps.host.requestUpdate();
  }

  #left(open: CustomerChange, changed: boolean): void {
    if (this.#open !== open) return;
    this.close();
    if (changed) void this.#deps.openInvoice(open.saleId).then(() => this.#deps.focusTicket());
    else this.#deps.focusTicket();
  }

  render() {
    const open = this.#open;
    if (open === null) return nothing;
    return html`<till-customer-change-screen
      .change=${open}
      .api=${this.#deps.api()}
      .lookupAddress=${this.#deps.lookupAddress}
      .backLabel=${this.#deps.invoiceNumber()}
      @customer-change-done=${() => this.#left(open, true)}
      @customer-change-cancel=${() => this.#left(open, false)}
    ></till-customer-change-screen>`;
  }
}
