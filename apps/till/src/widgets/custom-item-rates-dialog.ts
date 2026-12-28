import {
  LitElement,
  css,
  html,
  nothing,
  type ReactiveController,
  type ReactiveControllerHost,
} from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import {
  baseStyles,
  draftScopeFor,
  focusFirstInvalid,
  saveActionState,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtDialog,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { stringToBasisPoints } from "@waitron/shared";
import { t } from "../i18n/t.js";
import { money } from "../state/discount-check-words.js";
import { takeawayRateOptions } from "./custom-item-dialog.js";
import { trackDialog } from "./track-dialog.js";

/** A custom item that needs a takeaway rate, named as the basket names it. */
export interface RateItem {
  key: string;
  name: string;
  /** VAT included, as a dot-decimal string; tells apart two items staff named alike. */
  price?: string;
}

/** The rate chosen for each item, by its key, in basis points. */
export interface CustomItemRates {
  rates: Record<string, number>;
}

type Draft = Record<string, string>;

const sameDraft = (a: Draft, b: Draft): boolean =>
  Object.keys({ ...a, ...b }).every((key) => a[key] === b[key]);

@customElement("till-custom-item-rates-dialog")
export class TillCustomItemRatesDialog extends LitElement {
  static override styles = [
    baseStyles,
    css`
      .prompt {
        margin: 0 0 var(--wt-space-4);
        color: var(--wt-color-text-muted);
      }

      .fields {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-4);
        inline-size: min(var(--wt-till-form-column-width), 100%);
      }
    `,
  ];

  @property({ attribute: false }) items: readonly RateItem[] = [];
  /** The area's takeaway VAT rates as decimal strings (`"21.00"`), from the start read. */
  @property({ attribute: false }) rates: readonly string[] = [];

  @state() private draft: Draft = {};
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
    scope.commit({});
  }

  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  #rateOf(key: string): string {
    const rate = this.draft[key] ?? "";
    return this.rates.includes(rate) ? rate : "";
  }

  #ready(): boolean {
    return this.items.length > 0 && this.items.every(({ key }) => this.#rateOf(key) !== "");
  }

  #change(key: string, rate: string): void {
    if (!this.isConnected || !this.active) return;
    this.draft = { ...this.draft, [key]: rate };
    this.#scope?.changed();
  }

  async #choose(): Promise<void> {
    if (!this.isConnected || !this.active || !this.items.length || !this.rates.length) return;
    if (!this.#ready()) {
      this.attempted = true;
      await focusFirstInvalid(this.shadowRoot!);
      return;
    }
    const rates = Object.fromEntries(
      this.items.map(({ key }) => [key, stringToBasisPoints(this.#rateOf(key))]),
    );
    this.active = false;
    this.#scope?.commit({ ...this.draft });
    this.#scope?.dispose();
    this.#scope = undefined;
    this.dispatchEvent(
      new CustomEvent<CustomItemRates>("custom-item-rates", {
        detail: { rates },
        bubbles: true,
        composed: true,
      }),
    );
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
    this.dispatchEvent(
      new CustomEvent("custom-item-rates-cancel", { bubbles: true, composed: true }),
    );
  }

  override render() {
    const ready = this.#ready();
    const { unchanged } = saveActionState(this.#scope);
    const options = takeawayRateOptions(this.rates);
    return html`<wt-dialog
      ${trackDialog()}
      .open=${this.active}
      .beforeClose=${this.#leave ? this.#beforeClose : undefined}
      .heading=${t("custom_item.rates_title")}
      @wt-close=${(event: Event) => this.#closed(event)}
    >
      <p class="prompt">${t("custom_item.rates_prompt")}</p>
      <div class="fields">
        ${this.items.map(
          ({ key, name, price }) =>
            html`<wt-combobox
              name="takeawayRate"
              data-item=${key}
              label=${name}
              hint=${price === undefined ? "" : money(price)}
              search="never"
              preserve-order
              required
              .invalid=${this.attempted && this.#rateOf(key) === ""}
              .options=${options}
              .value=${this.#rateOf(key)}
              @wt-change=${(event: CustomEvent<{ value: string }>) => {
                event.stopPropagation();
                this.#change(key, event.detail.value);
              }}
            ></wt-combobox>`,
        )}
      </div>
      <wt-form-actions
        slot="footer"
        .error=${this.rates.length === 0 ? t("custom_item.rates_none") : ""}
      >
        <wt-button
          slot="cancel"
          data-rates-cancel
          variant="secondary"
          @click=${() => this.#cancel()}
        >
          ${t("action.cancel")}
        </wt-button>
        <wt-button
          data-rates-choose
          variant=${ready && !unchanged ? "primary" : "secondary"}
          ?disabled=${!this.items.length || !this.rates.length || (this.attempted && !ready)}
          @click=${() => void this.#choose()}
        >
          ${t("action.choose")}
        </wt-button>
      </wt-form-actions>
    </wt-dialog>`;
  }
}

/**
 * Opens one rates dialog at a time in its host's render, and answers the rates chosen by item key,
 * or null when staff cancel, the host leaves the page, or `session` has moved on meanwhile.
 */
export class CustomItemRatesAsk implements ReactiveController {
  #asking?: { items: readonly RateItem[]; answer: (rates: Record<string, number> | null) => void };

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly rates: () => readonly string[],
    private readonly session: () => unknown,
  ) {
    host.addController(this);
  }

  /** A second question while one is open answers the first null. */
  readonly ask = async (items: readonly RateItem[]): Promise<Record<string, number> | null> => {
    this.#answer(null);
    const session = this.session();
    const rates = await new Promise<Record<string, number> | null>((resolve) => {
      this.#asking = { items, answer: resolve };
      this.host.requestUpdate();
    });
    return session === this.session() ? rates : null;
  };

  #answer(rates: Record<string, number> | null): void {
    const asking = this.#asking;
    this.#asking = undefined;
    if (asking === undefined) return;
    this.host.requestUpdate();
    asking.answer(rates);
  }

  hostDisconnected(): void {
    this.#answer(null);
  }

  render() {
    const asking = this.#asking;
    if (asking === undefined) return nothing;
    return keyed(
      asking,
      html`<till-custom-item-rates-dialog
        .items=${asking.items}
        .rates=${this.rates()}
        @custom-item-rates=${(event: CustomEvent<CustomItemRates>) =>
          asking === this.#asking && this.#answer(event.detail.rates)}
        @custom-item-rates-cancel=${() => asking === this.#asking && this.#answer(null)}
      ></till-custom-item-rates-dialog>`,
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-custom-item-rates-dialog": TillCustomItemRatesDialog;
  }
}
