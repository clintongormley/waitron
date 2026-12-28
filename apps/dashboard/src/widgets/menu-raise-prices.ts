import { isProductPrice } from "@waitron/menu/src/price-limits.js";
import { draftScopeFor, type DraftScope, type LeaveReason } from "@waitron/ui";
import { html, nothing, type LitElement } from "lit";
import type { Product } from "../api/client.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { MenuStructureSave } from "./menu-structure-save.js";

export class MenuRaisePrices {
  #open = false;
  #percent = false;
  #touched = false;
  #value = "";
  #error = "";

  #scope?: DraftScope<string>;
  constructor(
    private readonly host: LitElement,
    private readonly restoreFocus: () => void,
    private readonly beforeClose: (scope: object, reason: LeaveReason) => Promise<boolean>,
  ) {
    host.addController(this);
  }

  readonly #beforeClose = (reason: LeaveReason) => this.beforeClose(this, reason);

  open() {
    this.#open = true;
    this.#percent = false;
    this.#reset();
    this.hostConnected();
  }

  hostConnected() {
    if (!this.#open || this.#scope) return;
    this.#scope = draftScopeFor<string>(this.host, {
      id: this,
      parent: this.host,
      current: () => this.#value,
      snapshot: (value) => value,
      equal: (a, b) => a === b,
      restore: (value) => {
        this.#value = value;
      },
    }).scope;
    this.#scope.commit("");
  }

  #reset() {
    this.#value = "";
    this.#touched = false;
    this.#scope?.changed();
    this.#error = "";
    this.host.requestUpdate();
  }

  hostDisconnected() {
    this.#scope?.dispose();
    this.#scope = undefined;
  }

  close = () => {
    if (!this.#open) return;
    this.hostDisconnected();
    this.#open = false;
    this.host.requestUpdate();
  };

  #finish = () => {
    this.restoreFocus();
    this.close();
  };

  notice(count: number) {
    return count === 1
      ? t("menus.raised_one")
      : fill("menus.raised_many", { count: String(count) });
  }

  render(save: MenuStructureSave, products: readonly Product[], name: string) {
    if (!this.#open) return nothing;
    const valid = isProductPrice(this.#value) && Number(this.#value) > 0;
    return html`<wt-modal
      size="compact"
      open
      data-test="raise-prices"
      description=${name}
      description-subtitle
      heading=${t("menus.raise")}
      .beforeClose=${this.#beforeClose}
      @wt-close=${this.#finish}
    >
      <div class="fields">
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
          name="increase"
          required
          locale=${this.#percent ? nothing : currentLocale()}
          decimal-locale=${this.#percent ? currentLocale() : nothing}
          fixed-unit
          .error=${this.#touched && this.#value.trim() && !valid ? t("menus.invalid_increase") : ""}
          @focusout=${() => {
            this.#touched = true;
            this.host.requestUpdate();
          }}
          unit=${this.#percent ? "%" : ""}
          .value=${this.#value}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            this.#value = event.detail.value;
            this.#scope?.changed();
            this.#error = "";
            this.host.requestUpdate();
          }}
        ></wt-price-input>
      </div>
      <wt-form-actions slot="footer" .error=${this.#error}>
        <wt-button
          slot="cancel"
          variant="secondary"
          data-test="raise-cancel"
          @click=${(event: Event) => void (event.currentTarget as HTMLElement).closest("wt-modal")!.requestClose("cancel")}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-test="raise-apply"
          variant="primary"
          .disabled=${!valid || save.saving}
          @click=${() => {
            this.#error = t("menus.raise_failed");
            if (
              save.draft.raisePrices(
                products,
                this.#value,
                this.#percent,
                save.typePrice.bind(save),
                (reason, id) => {
                  if (reason === "unloaded") {
                    this.#error = t("menus.load_error");
                    return;
                  }
                  const product = products.find((item) => item.id === id);
                  this.#error = product
                    ? fill(`menus.raise_${reason}`, { name: product.name })
                    : t("menus.set_menu_products_load_error");
                },
              )
            )
              this.#finish();
            else {
              this.host.requestUpdate();
            }
          }}
          >${t("menus.apply")}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }
}
