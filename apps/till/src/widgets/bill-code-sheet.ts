import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { qrSvg } from "@waitron/shared/src/qr.js";
import { baseStyles, formMessage, formMessageStyles } from "@waitron/ui";
import { codeSquare, codeSquareStyles } from "@waitron/ui/src/code-square.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import type { TillApi } from "../api/client.js";
import { READ_LIMIT_MS } from "../api/till-request.js";
import { fill, t } from "../i18n/t.js";
import { startFirstRead, type FirstReadView } from "../state/first-read.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { firstReadNotice, firstReadNoticeStyles } from "./first-read-notice.js";
import { trackDialog } from "./track-dialog.js";

/** The code a guest scans to open one table bill on their phone. */
@customElement("till-bill-code-sheet")
export class TillBillCodeSheet extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    firstReadNoticeStyles,
    codeSquareStyles,
    css`
      .code-square {
        padding: var(--wt-space-3) var(--wt-space-4) var(--wt-space-5);
      }
      .first-content-read {
        inline-size: 100%;
        block-size: 100%;
        min-block-size: 0;
        align-content: stretch;
        text-align: start;
      }
      .first-content-read .first-read-notice {
        inset-inline: var(--wt-space-3);
      }
      .foot {
        --wt-form-message-margin: calc(var(--wt-space-4) - var(--wt-space-3)) 0 0;
        display: grid;
        gap: var(--wt-space-3);
        inline-size: 100%;
      }
    `,
  ];

  @property({ attribute: false }) api?: TillApi;
  @property({ attribute: false }) partyId = "";
  @property({ attribute: false }) billId = "";
  @property({ attribute: false }) table = "";
  @property({ attribute: false }) bill = "";
  /** Undefined while the link is awaited, null when the box gave none. */
  @state() private code?: string | null;
  @state() private wait: FirstReadView = "quiet";
  #read?: { cancel: () => void };

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#read?.cancel();
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has("billId")) void this.#load();
  }

  async #load(): Promise<void> {
    this.#read?.cancel();
    this.code = undefined;
    this.wait = "quiet";
    const read = startFirstRead(
      (signal) => this.api!.billLink(this.partyId, this.billId, { signal }),
      (stage) => (this.wait = stage),
      READ_LIMIT_MS,
    );
    this.#read = read;
    const code = await read.result.then(({ url }) => qrSvg(url)).catch(() => null);
    if (this.#read === read) this.code = code;
  }

  override render() {
    const about = `${this.table} · ${this.bill}`;
    return html`<wt-step-sheet
      ${trackDialog()}
      open
      modal
      focus-sheet
      .heading=${t("table.show_bill_code")}
      name-detail=${about}
    >
      ${codeSquare({
        name: about,
        label: fill(t("table.bill_code"), { bill: this.bill }),
        code: this.code,
        loading: html`<div class="first-content-read">
          ${this.wait === "quiet" ? nothing : html`<wt-placeholder></wt-placeholder>`}
          ${firstReadNotice(this.wait)}
        </div>`,
      })}
      ${
        this.code === null
          ? html`<div class="foot" slot="footer">
              ${formMessage(t("sale.error"))}
              <wt-button variant="primary" data-retry-link @click=${() => void this.#load()}
                >${t("server.try_again")}</wt-button
              >
            </div>`
          : nothing
      }
    </wt-step-sheet>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-bill-code-sheet": TillBillCodeSheet;
  }
}
