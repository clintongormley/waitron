import { css, html, type LitElement } from "lit";
import "@waitron/ui/src/components/wt-toast.js";
import type { DashboardApi } from "../api/client.js";
import type { OrderRowDto } from "../api/orders-api.js";
import { t } from "../i18n/t.js";
import "./order-reprint-dialog.js";

/** A page's print window for its orders, and the message once a print is queued. */
export class OrderPrinting {
  static readonly styles = css`
    wt-toast {
      position: fixed;
      inset-block-end: calc(var(--wt-space-3) + env(safe-area-inset-bottom));
      inset-inline-end: var(--wt-space-3);
      max-inline-size: min(calc(100% - 2 * var(--wt-space-3)), calc(var(--wt-tap-min) * 11));
      z-index: 40;
      overflow-wrap: anywhere;
    }
  `;
  #row: OrderRowDto | null = null;
  #mode: "receipt" | "choose" = "receipt";
  #notice: string | null = null;
  #fromDetail = false;

  constructor(
    private readonly page: LitElement,
    private readonly detailOpener: () => HTMLElement | null,
  ) {}

  open(row: OrderRowDto, fromDetail = false): void {
    this.#fromDetail = fromDetail;
    this.#mode = row.invoiceType === "F1" ? "choose" : "receipt";
    this.#show(row, this.#notice);
  }

  readonly openFromDetail = (event: CustomEvent<{ row: OrderRowDto }>): void =>
    this.open(event.detail.row, true);

  /** Order details now shows the order `id`, or none. */
  detailChanged(id: string | null): void {
    this.#show(this.#fromDetail ? null : this.#row, id === null ? this.#notice : null);
  }

  #show(row: OrderRowDto | null, notice: string | null): void {
    this.#row = row;
    this.#notice = notice;
    this.page.requestUpdate();
  }

  /** Drawn inside Order details while that is open, else on the page. */
  confirmation() {
    return html`<wt-toast
      .open=${this.#notice !== null}
      .message=${this.#notice ?? ""}
      close-label=${t("action.close")}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#show(this.#row, null);
      }}
    ></wt-toast>`;
  }

  window(api: DashboardApi) {
    return html`<dashboard-order-reprint-dialog
      .api=${api}
      .row=${this.#row}
      .mode=${this.#mode}
      .opener=${this.#fromDetail ? this.detailOpener() : null}
      @wt-close=${() => this.#show(null, this.#notice)}
      @order-print-queued=${(event: CustomEvent<string>) => this.#show(null, event.detail)}
    ></dashboard-order-reprint-dialog>`;
  }
}
