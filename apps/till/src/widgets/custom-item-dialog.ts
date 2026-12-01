import { LitElement, css, html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  draftScopeFor,
  focusFirstInvalid,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtDialog,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-price-input.js";
import { stringToBasisPoints } from "@waitron/shared";
import type { Station } from "../api/kitchen-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { percentText } from "../state/discount-check-words.js";
import { pressIfEnabled } from "../state/pad-keys.js";
import { chooseFullInvoice } from "./counter-error-message.js";
import { trackDialog } from "./track-dialog.js";
import "./numeric-pad.js";

export interface CustomItemDetail {
  name: string;
  /** VAT included, as an exact dot-decimal string. */
  unitPriceGross: string;
  /** Null on an order eaten here. */
  takeawayRateBp: number | null;
  /** Null sends it nowhere. */
  makeAt: string | null;
}

/** The server's limit (`apps/server/src/custom-item.ts`), counted in characters as it counts. */
const NAME_LIMIT = 60;
// Line breaks and other control characters would reach kitchen and receipt printers.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const PRICE = /^\d{1,12}(?:\.\d{1,2})?$/;
const NOWHERE = "__custom_item_nowhere__";

interface Draft {
  name: string;
  price: string;
  rate: string;
  makeAt: string;
}

const EMPTY: Draft = { name: "", price: "", rate: "", makeAt: NOWHERE };

/** The area's takeaway rates as bare percentages, highest first. */
export const takeawayRateOptions = (rates: readonly string[]) =>
  [...rates]
    .sort((a, b) => stringToBasisPoints(b) - stringToBasisPoints(a))
    .map((rate) => ({ value: rate, label: percentText(stringToBasisPoints(rate)) }));

const collapse = (name: string): string => name.replace(/ {2,}/g, " ").trim();
/** `"12."`, mid-entry on the pad, is 12. */
const priceText = (price: string): string => price.replace(/\.$/, "").replace(/^0+(?=\d)/, "");
const priceGiven = (price: string): boolean => price !== "" && !/^0*\.?0*$/.test(price);

const sameDraft = (a: Draft, b: Draft): boolean =>
  collapse(a.name) === collapse(b.name) &&
  priceText(a.price) === priceText(b.price) &&
  a.rate === b.rate &&
  a.makeAt === b.makeAt;

@customElement("till-custom-item-dialog")
export class TillCustomItemDialog extends LitElement {
  static override styles = [
    baseStyles,
    css`
      /* Two columns, fields beside the pad, where the window has room for both; one on a phone. */
      .layout {
        --column: calc(var(--wt-till-form-column-width) * 3 / 4);
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--column)), 1fr));
        align-items: start;
        gap: var(--wt-space-4);
        inline-size: min(
          calc(2 * var(--column) + var(--wt-space-4)),
          calc(var(--wt-dialog-max-width) - 2 * var(--wt-space-5))
        );
        max-inline-size: 100%;
      }

      .fields {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-4);
        min-inline-size: 0;
      }

      .pad-wrap {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-3);
        min-inline-size: 0;
      }

      .pad-wrap:focus {
        outline: none;
      }
    `,
  ];

  /** Whether the order is taken away, so the window asks for a takeaway VAT rate. */
  @property({ type: Boolean }) takeaway = false;
  @property({ attribute: false }) stations: readonly Pick<Station, "id" | "name">[] = [];
  /** The area's takeaway VAT rates as decimal strings (`"21.00"`), from the start read. */
  @property({ attribute: false }) rates: readonly string[] = [];
  /** Why the parent refused the last Add, shown above the buttons until a field changes. */
  @property() refusal = "";
  /** Whether {@link refusal} offers Full invoice: an empty basket over the limit has no item to
   * remove. */
  @property({ type: Boolean, attribute: "full-invoice" }) fullInvoice = false;
  /** Whether the order can be switched to eaten here, named when there is no takeaway rate. */
  @property({ type: Boolean, attribute: "eat-here-switch" }) eatHereSwitch = false;

  @state() private draft: Draft = { ...EMPTY };
  @state() private attempted = false;
  @state() private active = true;
  #scope?: DraftScope<Draft>;
  #leave?: LeaveCoordinator;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override willUpdate(): void {
    if (!this.isConnected || !this.active || this.#scope) return;
    const { coordinator, scope } = draftScopeFor<Draft>(this, {
      id: this,
      current: () => this.draft,
      snapshot: (value) => ({ ...value }),
      equal: sameDraft,
      restore: (value) => (this.draft = { ...value }),
    });
    this.#leave = coordinator;
    this.#scope = scope;
    scope.commit({ ...EMPTY });
  }

  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  override async firstUpdated(): Promise<void> {
    await this.renderRoot.querySelector<WtDialog>("wt-dialog")!.updateComplete;
    this.renderRoot.querySelector<HTMLElement>('wt-input[name="name"]')?.focus();
  }

  #rateValue(): string {
    return this.takeaway && this.rates.includes(this.draft.rate) ? this.draft.rate : "";
  }

  /** A station the list no longer holds reads as Nowhere, as the field shows it. */
  #makeAtValue(): string {
    return this.stations.some(({ id }) => id === this.draft.makeAt) ? this.draft.makeAt : NOWHERE;
  }

  /** A takeaway order with no rate to choose, which no entry in this window can fix. */
  #noRates(): boolean {
    return this.takeaway && this.rates.length === 0;
  }

  #nameError(): string {
    const name = this.draft.name;
    if (CONTROL.test(name)) return t("custom_item.name_invalid");
    const collapsed = collapse(name);
    if ([...collapsed].length > NAME_LIMIT) return t("custom_item.name_too_long");
    return collapsed === "" ? t("custom_item.name_required") : "";
  }

  #priceError(): string {
    return PRICE.test(priceText(this.draft.price)) && priceGiven(this.draft.price)
      ? ""
      : t("custom_item.price_invalid");
  }

  #rateError(): string {
    return this.takeaway && this.#rateValue() === "" ? t("custom_item.rate_required") : "";
  }

  #change(patch: Partial<Draft>): void {
    if (!this.isConnected || !this.active) return;
    this.draft = { ...this.draft, ...patch };
    this.#scope?.changed();
    if (this.refusal === "") return;
    // Told, the parent clears its own copy, so the same refusal shows again on the next Add.
    this.refusal = "";
    this.dispatchEvent(new CustomEvent("custom-item-edit", { bubbles: true, composed: true }));
  }

  #onNameKey(event: KeyboardEvent): void {
    if (event.key !== "Enter" || event.defaultPrevented || event.isComposing) return;
    event.preventDefault();
    this.renderRoot.querySelector<HTMLElement>(".pad-wrap")!.focus();
  }

  async #add(): Promise<void> {
    if (!this.isConnected || !this.active || this.#noRates()) return;
    if (saveActionState(this.#scope).unchanged) return;
    this.attempted = true;
    if (this.#nameError() !== "" || this.#priceError() !== "" || this.#rateError() !== "") {
      await this.updateComplete;
      await focusFirstInvalid(this.shadowRoot!);
      return;
    }
    const rate = this.#rateValue();
    const detail: CustomItemDetail = {
      name: collapse(this.draft.name),
      unitPriceGross: priceText(this.draft.price),
      takeawayRateBp: this.takeaway ? stringToBasisPoints(rate) : null,
      makeAt: this.#makeAtValue() === NOWHERE ? null : this.#makeAtValue(),
    };
    // A listener that refuses the item cancels the event, and the draft stays unsaved.
    const taken = this.dispatchEvent(
      new CustomEvent<CustomItemDetail>("custom-item-add", {
        detail,
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    if (taken) this.#scope?.commit({ ...this.draft });
  }

  #cancel(): void {
    if (!this.isConnected || !this.active) return;
    void this.renderRoot.querySelector<WtDialog>("wt-dialog")!.requestClose("cancel");
  }

  #closed(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || !this.isConnected || !this.active) return;
    this.active = false;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.dispatchEvent(new CustomEvent("custom-item-cancel", { bubbles: true, composed: true }));
  }

  #rateField(error: string) {
    if (!this.takeaway || this.#noRates()) return nothing;
    return html`<wt-combobox
      name="takeawayRate"
      label=${t("custom_item.rate")}
      search="never"
      preserve-order
      required
      .options=${takeawayRateOptions(this.rates)}
      .value=${this.#rateValue()}
      .error=${error}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        this.#change({ rate: event.detail.value });
      }}
    ></wt-combobox>`;
  }

  override render() {
    const nameError = this.attempted ? this.#nameError() : "";
    const priceError = this.attempted ? this.#priceError() : "";
    const rateError = this.attempted ? this.#rateError() : "";
    const marked = nameError !== "" || priceError !== "" || rateError !== "";
    const noRates = this.#noRates();
    const { unchanged } = saveActionState(this.#scope);
    const footer = noRates
      ? t(
          this.eatHereSwitch
            ? "custom_item.no_takeaway_rates_eat_here"
            : "custom_item.no_takeaway_rates",
        )
      : marked
        ? t("form.fix_fields")
        : this.refusal;
    const pressAdd = () => pressIfEnabled(this.renderRoot.querySelector("[data-custom-add]"));
    return html`<wt-dialog
      ${trackDialog()}
      .open=${this.active}
      .beforeClose=${this.#leave ? this.#beforeClose : undefined}
      .heading=${t("custom_item.title")}
      @wt-close=${(event: Event) => this.#closed(event)}
    >
      <div class="layout">
        <div class="fields">
          <wt-input
            name="name"
            autocomplete="off"
            required
            .label=${t("custom_item.name")}
            .value=${live(this.draft.name)}
            .error=${nameError}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              this.#change({ name: event.detail.value });
            }}
            @keydown=${(event: KeyboardEvent) => this.#onNameKey(event)}
          ></wt-input>
          <wt-combobox
            name="makeAt"
            label=${t("custom_item.send_to")}
            search="never"
            .options=${[
              { value: NOWHERE, fixed: true, label: t("custom_item.nowhere") },
              ...this.stations.map(({ id, name }) => ({ value: id, label: name })),
            ]}
            .value=${this.#makeAtValue()}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              this.#change({ makeAt: event.detail.value });
            }}
          ></wt-combobox>
          ${this.#rateField(rateError)}
        </div>
        <div class="pad-wrap" tabindex="-1" role="group" aria-label=${t("custom_item.price")}>
          <wt-price-input
            name="price"
            fixed-unit
            align-amount-end
            required
            .label=${t("custom_item.price")}
            .locale=${currentLocale()}
            .value=${live(this.draft.price)}
            .error=${priceError}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              this.#change({ price: event.detail.value });
            }}
            @keydown=${(event: KeyboardEvent) =>
              submitOnEnter(event, this.renderRoot.querySelector("[data-custom-add]"))}
          ></wt-price-input>
          <till-numeric-pad
            .value=${this.draft.price}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              this.#change({ price: event.detail.value });
            }}
            @pad-enter=${pressAdd}
          ></till-numeric-pad>
        </div>
      </div>
      <wt-form-actions slot="footer" .error=${footer}>
        ${
          this.fullInvoice && footer === this.refusal && this.refusal !== ""
            ? html`<wt-button
                slot="secondary"
                variant="secondary"
                data-over-limit-full-invoice
                @click=${chooseFullInvoice}
                >${t("invoice.full")}</wt-button
              >`
            : nothing
        }
        <wt-button
          slot="cancel"
          data-custom-cancel
          variant="secondary"
          @click=${() => this.#cancel()}
        >
          ${t("action.cancel")}
        </wt-button>
        <wt-button
          data-custom-add
          variant=${unchanged || noRates ? "secondary" : "primary"}
          ?disabled=${unchanged || noRates || marked}
          @click=${() => void this.#add()}
        >
          ${t("action.add")}
        </wt-button>
      </wt-form-actions>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-custom-item-dialog": TillCustomItemDialog;
  }
}
