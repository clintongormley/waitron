import { compareDecimal, decimal, formatMoney, subtractDecimal } from "@waitron/shared";
import {
  type TipUseRequest,
  amountField,
  baseStyles,
  draftScopeFor,
  EMPTY_REQUIRED,
  ignoreEarlyPress,
  type LeaveReason,
  refundFooter,
  refundStepStyles,
  typedMoney,
  visuallyHiddenStyles,
} from "@waitron/ui";
import { billMoneyWords, fill } from "@waitron/ui/src/i18n/bill-money-strings.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-button.js";
import { css, html, LitElement, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { changedRefund, settlementWidth } from "./order-money.js";
import { currentLocale, t } from "../i18n/t.js";

import type { OrderMoney } from "../api/orders-api.js";
import { codeMessage } from "../i18n/codes.js";

export function tipForm(
  balance: OrderMoney,
  busy: boolean,
  error: string | null,
  confirmed: boolean,
  close: () => void,
  send: (tip: TipUseRequest) => void,
) {
  if (!balance.tipToUse && !busy)
    return changedRefund(
      (confirmed && error) || codeMessage("bill.changed"),
      close,
      billMoneyWords(currentLocale())["use_tip.title"],
    );
  return html`<dashboard-order-use-tip
    .limit=${balance.tipToUse ?? "0.00"}
    .outstanding=${balance.outstanding}
    .error=${error ?? ""}
    .busy=${busy}
    @use-tip=${(event: CustomEvent<string>) => send({ submissionId: crypto.randomUUID(), amount: event.detail, outstanding: balance.outstanding })}
    @use-tip-close=${close}
  ></dashboard-order-use-tip>`;
}

@customElement("dashboard-order-use-tip")
export class OrderUseTip extends LitElement {
  static override styles = [
    baseStyles,
    settlementWidth,
    refundStepStyles,
    css`
      [role="status"] {
        ${visuallyHiddenStyles}
      }
    `,
  ];
  @property() error = "";
  @property() limit = "0.00";
  @property() outstanding = "0.00";
  @property({ type: Boolean }) busy = false;
  @state() private typed: string | null = null;
  @state() private attempted = false;
  #notice = "";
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

  readonly #beforeClose = async (reason: LeaveReason) =>
    !this.busy &&
    (!this.#draft?.coordinator ||
      (await this.#draft.coordinator.request({ scopes: [this], reason, proceed() {} })) ===
        "proceeded");

  get #amount() {
    const amount = typedMoney(this.typed ?? this.limit);
    return amount &&
      compareDecimal(amount, decimal("0")) > 0 &&
      compareDecimal(amount, decimal(this.limit)) <= 0
      ? amount
      : null;
  }

  override willUpdate(changed: PropertyValues<this>) {
    const previous = changed.get("limit");
    if (!previous) return;
    this.#notice = "";
    if (compareDecimal(decimal(previous), decimal(this.limit)) > 0) {
      const locale = currentLocale();
      this.#notice = fill(billMoneyWords(locale)["give_back.method_limit"], {
        amount: formatMoney(this.limit, locale),
      });
      if (!this.#amount) this.attempted = true;
    }
  }

  #send() {
    if (this.busy) return;
    const amount = this.#amount;
    if (!amount) {
      this.attempted = true;
      this.renderRoot.querySelector("wt-price-input")?.focus();
      return;
    }
    this.busy = true;
    this.dispatchEvent(new CustomEvent("use-tip", { detail: amount }));
  }

  override render() {
    const locale = currentLocale();
    const words = billMoneyWords(locale);
    const title = words["use_tip.title"];
    const amount = this.#amount;
    const left = amount && subtractDecimal(decimal(this.outstanding), amount);
    const invalid = this.attempted && !amount;
    const { field } = amountField({
      name: "tip",
      label: words["use_tip.amount"],
      required: true,
      locale,
      value: this.typed ?? this.limit,
      disabled: this.busy,
      error: !invalid
        ? ""
        : this.typed === ""
          ? EMPTY_REQUIRED
          : fill(words["bill_refund.amount_invalid"], { amount: formatMoney(this.limit, locale) }),
      change: (event) => {
        this.typed = event.detail.value;
      },
    });
    return html`<wt-dialog
      form-width
      .open=${true}
      heading=${title}
      .beforeClose=${this.#beforeClose}
      @wt-close=${() => {
        this.#draft?.scope.dispose();
        this.dispatchEvent(new CustomEvent("use-tip-close"));
      }}
    >
      <div class="body-step"><span role="status">${this.#notice}</span>${field}</div>
      ${refundFooter(
        html`<wt-form-actions .error=${this.error}>
          <p data-left-room slot="above">
            ${left && compareDecimal(left, decimal("0")) > 0 ? fill(words["use_tip.left"], { amount: formatMoney(left, locale) }) : "\u00a0"}
          </p>
          <wt-button
            slot="cancel"
            variant="secondary"
            .disabled=${this.busy}
            @click=${() => this.renderRoot.querySelector("wt-dialog")!.requestClose("cancel")}
            >${t("action.cancel")}</wt-button
          >
          <wt-button
            variant="primary"
            ${ignoreEarlyPress()}
            .loading=${this.busy}
            .disabled=${invalid || this.busy}
            @click=${this.#send}
            >${amount ? fill(words["use_tip.submit"], { amount: formatMoney(amount, locale) }) : title}</wt-button
          >
        </wt-form-actions>`,
      )}
    </wt-dialog>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-order-use-tip": OrderUseTip;
  }
}
