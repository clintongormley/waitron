import {
  compareDecimal,
  decimal,
  formatMoney,
  isZeroDecimal,
  subtractDecimal,
} from "@waitron/shared";
import {
  draftScopeFor,
  type WtStepSheetDismissReason,
  baseStyles,
  EMPTY_REQUIRED,
  formMessage,
  refundFooter,
  refundStepStyles,
  submitOnEnter,
  visuallyHiddenStyles,
} from "@waitron/ui";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import { unsafeCSS, css, html, LitElement, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { currentLocale, t } from "../i18n/t.js";
import { billRefundSheetTitleStyles } from "./bill-refund-dialog.js";
import { DialogKeysFit } from "./compact-keys.js";
import { ignoreEarlyPress } from "./reason-steps.js";
import { refundAmount, refundAmountInvalid } from "./refund-payout.js";
import {
  sidewaysAmountEntryStyles,
  amountEntry,
  typedAmountEntryStyles,
} from "./till-amount-entry.js";
import { trackDialog } from "./track-dialog.js";

@customElement("till-bill-use-tip-dialog")
export class TillBillUseTipDialog extends LitElement {
  static override styles = [
    baseStyles,
    typedAmountEntryStyles,
    refundStepStyles,
    billRefundSheetTitleStyles,
    css`
      .body {
        inline-size: 100%;
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--wt-space-4);
      }
      [role="status"] {
        ${visuallyHiddenStyles}
      }
    `,
    sidewaysAmountEntryStyles(".layout", ".body"),
    css`
      .layout {
        grid-template-columns: minmax(0, 1fr);
      }

      till-numeric-pad {
        inline-size: 100%;
        justify-self: center;
      }
      @media ${unsafeCSS(LANDSCAPE_PHONE)} {
        till-numeric-pad[compact] {
          --wt-till-keypad-gap: var(--wt-space-1);
          --wt-till-keypad-row-height: var(--wt-tap-min);
        }
        .body {
          padding-block-start: var(--wt-space-3);
        }
      }
    `,
  ];
  @property() error = "";
  @property() limit = "0.00";
  @property() outstanding = "0.00";
  @property({ type: Boolean }) busy = false;
  @state() private typed: string | null = null;
  @state() private attempted = false;
  readonly #keys = new DialogKeysFit(this, () => refundAmountInvalid(this.limit));
  #notice = "";

  override willUpdate(changed: PropertyValues<this>) {
    const previous = changed.get("limit");
    if (previous && compareDecimal(decimal(previous), decimal(this.limit)) > 0) {
      this.#notice = t("give_back.method_limit").replace(
        "{amount}",
        formatMoney(this.limit, currentLocale()),
      );
      if (this.typed !== null && !refundAmount(this.typed, this.limit)) this.attempted = true;
    } else if (previous) this.#notice = "";
  }

  @state() private active = true;
  #draft?: ReturnType<typeof draftScopeFor<string | null>>;

  override connectedCallback() {
    super.connectedCallback();
    this.#draft = draftScopeFor<string | null>(this, {
      id: this,
      current: () => this.typed,
      snapshot: (value) => value,
      equal: (a, b) => a === b,
      restore: (value) => {
        this.typed = value;
      },
    });
  }

  override disconnectedCallback() {
    this.#draft?.scope.dispose();
    super.disconnectedCallback();
  }

  async #dismiss(reason: WtStepSheetDismissReason | "cancel") {
    if (this.busy || !this.active) return;
    const leave = this.#draft?.coordinator;
    if (
      leave &&
      (await leave.request({
        scopes: [this],
        reason: reason === "close" ? "cancel" : reason === "swipe" ? "backdrop" : reason,
        proceed() {},
      })) !== "proceeded"
    )
      return;
    this.active = false;
    this.#draft?.scope.dispose();
    await this.updateComplete;
    await this.shadowRoot!.querySelector("wt-step-sheet")!.updateComplete;
    this.dispatchEvent(new CustomEvent("use-tip-close"));
  }

  #submit() {
    if (this.busy || !this.active) return;
    const amount = refundAmount(this.typed ?? this.limit, this.limit);
    if (!amount) {
      this.attempted = true;
      return;
    }
    this.busy = true;
    this.dispatchEvent(new CustomEvent("use-tip", { detail: amount }));
  }

  override render() {
    const title = t("use_tip.title");
    const money = (value: string) => formatMoney(value, currentLocale());
    const value = this.typed ?? this.limit;
    const amount = refundAmount(value, this.limit);
    const error =
      !amount && this.attempted
        ? value.trim()
          ? refundAmountInvalid(this.limit)
          : EMPTY_REQUIRED
        : "";
    const left = amount && subtractDecimal(decimal(this.outstanding), decimal(amount));
    const entry = amountEntry({
      name: "amount",
      label: t("use_tip.amount"),
      compact: this.#keys.compactKeys,
      wideField: true,
      required: true,
      value,
      padValue: this.typed ?? "",
      error,
      disabled: this.busy,
      change: (event) => {
        event.stopPropagation();
        if (!this.busy) {
          this.#notice = "";
          this.typed = event.detail.value;
          this.#draft?.scope.changed();
        }
      },
      enter: () => {
        if (this.typed !== null) this.#submit();
      },
      keydown: (event) => {
        if (this.typed !== null)
          submitOnEnter(event, this.shadowRoot!.querySelector("wt-button[variant=primary]"));
      },
    });
    return html`<wt-step-sheet
      ${trackDialog()}
      modal
      form-layout
      .open=${this.active}
      @wt-step-sheet-dismiss=${(event: CustomEvent<{ reason: WtStepSheetDismissReason }>) => {
        event.stopPropagation();
        void this.#dismiss(event.detail.reason);
      }}
      .busy=${this.busy}
      .ariaLabel=${title}
      .closeLabel=${t("bill_pay.close")}
    >
      <h2 class="sheet-title" slot="heading">${title}</h2>
      <div class="layout">
        <div class="body"><span role="status">${this.#notice}</span>${entry.field}${entry.pad}</div>
      </div>
      ${refundFooter(
        html`${this.error ? formMessage(this.error) : null}<wt-form-actions>
            <p slot="above" data-left-room>
              ${left && !isZeroDecimal(decimal(left)) ? t("use_tip.left").replace("{amount}", money(left)) : "\u00a0"}
            </p>
            <wt-button
              slot="cancel"
              @click=${() => void this.#dismiss("cancel")}
              variant="secondary"
              .disabled=${this.busy}
              >${t("action.cancel")}</wt-button
            >
            <wt-button
              variant="primary"
              ${ignoreEarlyPress()}
              .loading=${this.busy}
              .disabled=${this.busy || !!error}
              @click=${this.#submit}
              >${amount ? t("use_tip.submit").replace("{amount}", money(amount)) : title}</wt-button
            >
          </wt-form-actions>`,
      )}
    </wt-step-sheet>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "till-bill-use-tip-dialog": TillBillUseTipDialog;
  }
}
