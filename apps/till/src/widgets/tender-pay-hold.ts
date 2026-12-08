import { html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { FormFeedback, formMessage, submitOnEnter, type LeaveReason } from "@waitron/ui";
import { PARTY_NAME_MAX } from "@waitron/shared";
import { t } from "../i18n/t.js";
import type { ParkOrderDetail, TillTenderPay, View } from "./tender-pay.js";
import { trackDialog } from "./track-dialog.js";

interface TenderPayHoldOptions {
  host: TillTenderPay;
  view: View;
  labelEntry: string;
  readonly parkDisabled: boolean;
  beforeParkClose: (reason: LeaveReason) => Promise<boolean>;
  finishEntry: () => void;
  entryChanged: () => void;
  cancel: () => void;
  requestCancel: () => void;
}

export class TenderPayHold {
  readonly #options: TenderPayHoldOptions;
  readonly #labelFeedback: FormFeedback;

  constructor(options: TenderPayHoldOptions) {
    this.#options = options;
    this.#labelFeedback = new FormFeedback(options.host);
  }

  startHolding(): void {
    const { host } = this.#options;
    if (!host.isConnected || this.#options.parkDisabled || this.#options.view !== "idle") return;
    this.#options.labelEntry = "";
    this.#labelFeedback.reset();
    this.#options.view = "holding";
    void host.updateComplete.then(async () => {
      const dialog = host.shadowRoot!.querySelector("wt-dialog")!;
      const field =
        host.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(".label-input");
      if (!field) return;
      await Promise.all([dialog.updateComplete, field.updateComplete]);
      if (host.isConnected && field.isConnected && !host.busy && this.#options.view === "holding")
        field.focus();
    });
  }

  #onLabelChange(event: Event): void {
    const { host } = this.#options;
    event.stopPropagation();
    if (!host.isConnected || !(event.currentTarget as HTMLElement).isConnected || host.busy) return;
    this.#options.labelEntry = (event as CustomEvent<{ value: string }>).detail.value;
    this.#options.entryChanged();
  }

  /** Reset before dispatch so a listener sees idle state even if it throws. */
  #park(): void {
    const { host } = this.#options;
    if (!host.isConnected || this.#options.parkDisabled || this.#options.view !== "holding") return;
    const label = this.#options.labelEntry.trim();
    this.#labelFeedback.press();
    if (label.length > PARTY_NAME_MAX) return;
    this.#options.finishEntry();
    this.#options.view = "idle";
    this.#options.labelEntry = "";
    host.dispatchEvent(
      new CustomEvent<ParkOrderDetail>("park-order", {
        detail: { label: label === "" ? undefined : label },
        bubbles: true,
        composed: true,
      }),
    );
  }

  renderHolding() {
    const { host } = this.#options;
    const invalidName =
      this.#labelFeedback.attempted && this.#options.labelEntry.trim().length > PARTY_NAME_MAX;
    return html`
      <wt-dialog
        ${trackDialog()}
        .open=${this.#options.view === "holding"}
        .heading=${t("action.hold")}
        .dismissible=${!host.busy}
        .beforeClose=${this.#options.beforeParkClose}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          if (this.#options.view === "holding") this.#options.cancel();
          void host.updateComplete.then(() => {
            if (this.#options.view === "idle")
              host.shadowRoot!.querySelector<HTMLElement>(".hold")?.focus();
          });
        }}
      >
        ${
          this.#options.view === "holding"
            ? html`
                <wt-input
                  @keydown=${(e: KeyboardEvent) => submitOnEnter(e, host.shadowRoot!.querySelector<HTMLElement>(".park"))}
                  name="label"
                  class="label-input"
                  .value=${live(this.#options.labelEntry)}
                  .label=${t("held.label_prompt")}
                  .error=${invalidName ? t("table.name_too_long") : ""}
                  ?disabled=${host.busy}
                  @wt-change=${(event: Event) => this.#onLabelChange(event)}
                ></wt-input>
                ${invalidName ? formMessage(t("form.fix_fields")) : nothing}
                <div slot="footer" class="actions">
                  <wt-button
                    class="park"
                    variant="primary"
                    size="lg"
                    ?disabled=${this.#options.parkDisabled || invalidName}
                    @click=${() => this.#park()}
                  >
                    ${t("action.hold")}
                  </wt-button>
                  <wt-button
                    class="cancel"
                    variant="secondary"
                    ?disabled=${host.busy}
                    @click=${() => this.#options.requestCancel()}
                  >
                    ${t("action.cancel")}
                  </wt-button>
                </div>
              `
            : nothing
        }
      </wt-dialog>
    `;
  }
}
