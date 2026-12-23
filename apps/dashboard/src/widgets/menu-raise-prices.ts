import { html, nothing, type LitElement } from "lit";
import type { Product } from "../api/client.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { MenuStructureSave } from "./menu-structure-save.js";

export class MenuRaisePrices {
  #open = false;
  #percent = false;
  #value = "";
  #error = "";

  constructor(private readonly host: LitElement) {}

  open() {
    this.#open = true;
    this.#percent = false;
    this.#reset();
  }

  #reset() {
    this.#value = "";
    this.#error = "";
    this.host.requestUpdate();
  }

  close = () => {
    this.#open = false;
    this.host.requestUpdate();
  };

  notice(count: number) {
    return count === 1
      ? t("menus.raised_one")
      : fill("menus.raised_many", { count: String(count) });
  }

  render(save: MenuStructureSave, products: readonly Product[], name: string) {
    if (!this.#open) return nothing;
    return html`<wt-modal
      size="compact"
      open
      data-test="raise-prices"
      heading=${t("menus.raise")}
      @wt-close=${this.close}
    >
      <div class="fields">
        <strong>${name}</strong>
        <wt-segmented-control
          fill
          equal-width
          .value=${this.#percent ? "percent" : "amount"}
          .options=${[
            { value: "amount", label: t("menus.amount") },
            { value: "percent", label: t("menus.percent") },
          ]}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            this.#percent = event.detail.value === "percent";
            this.#reset();
          }}
        ></wt-segmented-control>
        <wt-price-input
          label=${t("menus.increase")}
          locale=${currentLocale()}
          ?fixed-unit=${this.#percent}
          unit=${this.#percent ? "%" : ""}
          .value=${this.#value}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            this.#value = event.detail.value;
            this.#error = "";
            this.host.requestUpdate();
          }}
        ></wt-price-input>
      </div>
      <wt-form-actions slot="footer" .error=${this.#error}>
        <wt-button slot="cancel" variant="secondary" data-test="raise-cancel" @click=${this.close}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-test="raise-apply"
          variant="primary"
          .disabled=${!this.#value || save.saving}
          @click=${() => {
            if (
              save.draft.raisePrices(
                products,
                this.#value,
                this.#percent,
                save.typePrice.bind(save),
              )
            )
              this.close();
            else {
              this.#error = t("menus.raise_failed");
              this.host.requestUpdate();
            }
          }}
          >${t("menus.apply")}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }
}
