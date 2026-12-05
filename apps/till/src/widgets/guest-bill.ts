import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import {
  adjustmentLabel,
  guestBillLabelsFor,
  installedContentLanguagePresentation,
  receiptLabelsFor,
} from "@waitron/country-packs";
import {
  formatAbsoluteDate,
  formatClockTime,
  formatMoney,
  languageDisplayName,
} from "@waitron/shared";
import { baseStyles, type WtLocaleOption } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-language-chooser.js";
import "@waitron/ui/src/components/wt-placeholder.js";
import { fill, t } from "../i18n/t.js";
import type { GuestBillDiscount, GuestBillView } from "../state/guest-bill.js";

@customElement("till-guest-bill")
export class TillGuestBill extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        block-size: 100%;
      }
      header {
        background: var(--wt-color-bg);
      }
      .top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2) var(--wt-space-4) 0;
      }
      .skip {
        margin-inline-start: auto;
        --wt-action-text: var(--wt-color-text-muted);
        --wt-action-font-size: var(--wt-font-size-md);
        --wt-button-padding-inline: var(--wt-space-1);
      }
      .heading {
        padding: calc(var(--wt-space-3) + var(--wt-space-1) / 2) var(--wt-space-4)
          calc(var(--wt-space-1) + var(--wt-space-1) / 2);
      }
      .venue {
        margin: 0;
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
        color: var(--wt-color-text-muted);
      }
      h2 {
        margin: 0;
        font-size: var(--wt-font-size-xl);
        font-weight: var(--wt-font-weight-bold);
      }
      .when {
        margin: 0;
        font-size: var(--wt-font-size-md);
        color: var(--wt-color-text-muted);
      }
      .row,
      .discount {
        display: grid;
        grid-template-columns: calc(var(--wt-space-6) - var(--wt-space-1)) 1fr auto;
        gap: var(--wt-space-2);
        padding: calc(var(--wt-space-2) + 1px) var(--wt-space-4);
        border-bottom: 1px solid var(--wt-color-border);
        background: var(--wt-color-surface);
        font-variant-numeric: tabular-nums;
      }
      .discount {
        color: var(--wt-color-text-muted);
      }
      .discount .label {
        grid-column: 2;
      }
      .total {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: calc(var(--wt-space-3) + var(--wt-space-1) / 2) var(--wt-space-4);
        font-size: var(--wt-font-size-xl);
        font-weight: var(--wt-font-weight-bold);
        font-variant-numeric: tabular-nums;
      }
      .failed {
        margin: 0;
        padding: var(--wt-space-4);
      }
      .total wt-placeholder {
        inline-size: calc(var(--wt-space-6) * 3);
        block-size: var(--wt-font-size-xl);
      }
      wt-foot-button-bar wt-button {
        display: block;
      }
    `,
  ];

  @property({ attribute: false }) view!: GuestBillView;
  @state() private picked: string | undefined;

  #language(): string {
    return this.picked ?? this.view.language;
  }

  #onLocale(event: CustomEvent<{ code: string }>): void {
    event.stopPropagation();
    this.picked = event.detail.code;
  }

  #done(): void {
    this.dispatchEvent(new CustomEvent("guest-bill-done", { bubbles: true, composed: true }));
  }

  #options(): WtLocaleOption[] {
    return this.view.languages.map((code) => ({
      code,
      label: languageDisplayName(code, code, true, installedContentLanguagePresentation()),
    }));
  }

  #discount(discount: GuestBillDiscount, language: string) {
    const label = adjustmentLabel(discount.adjustment, language, receiptLabelsFor(language));
    return html`<div class="discount" data-guest-discount>
      <span class="label">${label}</span><span>−${formatMoney(discount.takes, language)}</span>
    </div>`;
  }

  override render() {
    const { view } = this;
    const language = this.#language();
    const labels = guestBillLabelsFor(language);
    const opened = `${formatAbsoluteDate(view.shownAt, language)}, ${formatClockTime(view.shownAt)}`;
    return html`<wt-full-screen-panel>
      <header slot="header">
        <div class="top">
          ${
            view.languages.length > 1
              ? html`<div role="group" aria-label=${t("guest_bill.language")}>
                  <wt-language-chooser
                    look="pill"
                    below-only
                    .active=${language}
                    .options=${this.#options()}
                    @wt-locale-selected=${this.#onLocale}
                  ></wt-language-chooser>
                </div>`
              : nothing
          }
          <wt-button class="skip" variant="ghost" data-guest-skip @click=${this.#done}
            >${t("guest_bill.skip")}</wt-button
          >
        </div>
        <div class="heading" lang=${language} data-guest-part>
          <p class="venue" data-guest-venue>${view.venueName}</p>
          <h2 id="guest-bill-heading">${labels.heading}</h2>
          <p class="when" data-guest-when>
            ${fill(labels.table, { table: view.table })} · ${opened}
          </p>
        </div>
      </header>
      <div lang=${language}>
        ${repeat(
          view.rows,
          (row) => row.id,
          (row) =>
            html`<div class="row" data-guest-row>
                <span>${row.quantity}</span><span>${row.name}</span
                ><span>${row.surcharge ? "+" : ""}${formatMoney(row.price, language)}</span>
              </div>
              ${row.discounts.map((discount) => this.#discount(discount, language))}`,
        )}
        ${view.billDiscounts.map((discount) => this.#discount(discount, language))}
        ${
          view.failed
            ? html`<p class="failed" role="alert" data-guest-failed>${t("table.error")}</p>`
            : nothing
        }
        <div class="total" data-guest-total ?hidden=${view.failed}>
          <span>${labels.total}</span>
          ${
            view.total === null
              ? html`<wt-placeholder></wt-placeholder>`
              : html`<span>${formatMoney(view.total, language)}</span>`
          }
        </div>
      </div>
      <wt-foot-button-bar slot="footer" lang=${language}>
        <wt-button variant="primary" data-guest-done @click=${this.#done}
          >${labels.handBack}</wt-button
        >
      </wt-foot-button-bar>
    </wt-full-screen-panel>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-guest-bill": TillGuestBill;
  }
}
