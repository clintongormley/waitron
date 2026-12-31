import { LitElement, css, html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { customElement, property, state } from "lit/decorators.js";
import {
  EMPTY_REQUIRED,
  baseStyles,
  draftScopeFor,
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
import { stringToBasisPoints } from "@waitron/shared";
import type { Station } from "../api/kitchen-api.js";
import { t } from "../i18n/t.js";
import { percentText } from "../state/discount-check-words.js";
import { pressIfEnabled } from "../state/pad-keys.js";
import { trackDialog } from "./track-dialog.js";
import { AmountFeedback, amountEntry, typedAmountEntryStyles } from "./till-amount-entry.js";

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
    typedAmountEntryStyles,
    baseStyles,
    css`
      wt-dialog[full-screen]::part(body) {
        padding: var(--wt-space-5);
        overflow: auto;
      }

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
  @property() refusal = "";
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) unanswered = false;
  /** Where the order's column starts, when the window opens over that column alone. */
  @property({ attribute: false }) panelInset = 0;

  @state() private draft: Draft = { ...EMPTY };
  readonly #feedback = new AmountFeedback(this);
  @state() private active = true;
  #scope?: DraftScope<Draft>;
  #leave?: LeaveCoordinator;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.busy &&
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
    return collapsed === "" ? EMPTY_REQUIRED : "";
  }

  #priceError(): string {
    if (this.draft.price === "") return EMPTY_REQUIRED;
    return PRICE.test(priceText(this.draft.price)) && priceGiven(this.draft.price)
      ? ""
      : t("custom_item.price_invalid");
  }

  #rateError(): string {
    return this.takeaway && this.#rateValue() === "" ? EMPTY_REQUIRED : "";
  }

  #change(patch: Partial<Draft>): void {
    if (!this.isConnected || !this.active) return;
    if (this.busy || this.unanswered) return;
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

  #add(): void {
    if (!this.isConnected || !this.active || this.busy || this.#noRates()) return;
    if (saveActionState(this.#scope).unchanged) return;
    this.#feedback.press();
    if (this.#nameError() !== "" || this.#priceError() !== "" || this.#rateError() !== "") {
      void this.#feedback.focus(this.shadowRoot!);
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

  #rateField(error: string, disabled: boolean) {
    if (!this.takeaway || this.#noRates()) return nothing;
    return html`<wt-combobox
      .disabled=${disabled}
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
    const nameError = this.#feedback.attempted ? this.#nameError() : "";
    const priceError = this.#feedback.error(this.#priceError());
    const rateError = this.#feedback.attempted ? this.#rateError() : "";
    const marked = nameError !== "" || priceError !== "" || rateError !== "";
    const noRates = this.#noRates();
    const { unchanged } = saveActionState(this.#scope);
    const footer = noRates ? t("custom_item.no_takeaway_rates") : this.refusal;
    const pressAdd = () => pressIfEnabled(this.renderRoot.querySelector("[data-custom-add]"));
    const disabled = this.busy || this.unanswered;
    const price = amountEntry({
      disabled,
      name: "price",
      label: t("custom_item.price"),
      required: true,
      value: this.draft.price,
      error: priceError,
      reserveError: t("custom_item.price_invalid"),
      change: (event) => {
        event.stopPropagation();
        this.#change({ price: event.detail.value });
      },
      keydown: (event) => submitOnEnter(event, this.renderRoot.querySelector("[data-custom-add]")),
      enter: pressAdd,
    });
    return html`<wt-dialog
      ${trackDialog()}
      .open=${this.active}
      .fullScreen=${this.panelInset > 0}
      .panelInset=${this.panelInset}
      .beforeClose=${this.#leave ? this.#beforeClose : undefined}
      .heading=${t("custom_item.title")}
      @wt-close=${(event: Event) => this.#closed(event)}
    >
      <div class="layout" ?inert=${disabled}>
        <div class="fields">
          <wt-input
            .disabled=${disabled}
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
            .disabled=${disabled}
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
          ${this.#rateField(rateError, disabled)}
        </div>
        <div class="pad-wrap" tabindex="-1" role="group" aria-label=${t("custom_item.price")}>
          ${price.field} ${price.pad}
        </div>
      </div>
      <wt-form-actions slot="footer" .error=${footer}>
        <wt-button
          slot="cancel"
          data-custom-cancel
          ?disabled=${this.busy}
          variant="secondary"
          @click=${() => this.#cancel()}
        >
          ${t("action.cancel")}
        </wt-button>
        <wt-button
          data-custom-add
          .loading=${this.busy}
          variant=${unchanged || noRates ? "secondary" : "primary"}
          ?disabled=${unchanged || noRates || marked}
          @click=${() => this.#add()}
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
