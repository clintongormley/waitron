import { decimal, formatMoney, stringToCents, subtractDecimal } from "@waitron/shared";
import {
  amountField,
  baseStyles,
  cashFrom,
  draftScopeFor,
  EMPTY_REQUIRED,
  type LeaveReason,
  readRefundDrawer,
  refundFooter,
  refundMaximum,
  typedMoney,
} from "@waitron/ui";
import { wayLines } from "@waitron/ui/src/bill-money/way-lines.js";
import { billMoneyWords, fill } from "@waitron/ui/src/i18n/bill-money-strings.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { html, LitElement, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { styleMap } from "lit/directives/style-map.js";
import type { OrderMoney } from "../api/orders-api.js";
import { codeMessage } from "../i18n/codes.js";
import { currentLocale, fill as label, t } from "../i18n/t.js";
import { moneyStyles } from "./order-money.js";
import type { ReopenedPayment } from "./order-reopen.js";

interface PayDraft {
  /** Null while the amount follows what the bill owes. */
  typed: string | null;
  way: "" | "cash" | "tip";
  drawer: string;
}

const sameDraft = (a: PayDraft, b: PayDraft) =>
  a.typed === b.typed && a.way === b.way && a.drawer === b.drawer;

interface PayHost {
  /** The person changed the amount, the way or the drawer. */
  edited: () => void;
  close: () => void;
  send: (payment: ReopenedPayment) => void;
}

export const payWindow = (
  balance: OrderMoney,
  bill: string,
  busy: boolean,
  refusal: string | null,
  host: PayHost,
) =>
  html`<dashboard-order-pay
    .balance=${balance}
    .bill=${bill}
    .busy=${busy}
    .refusal=${refusal ?? ""}
    .host=${host}
  ></dashboard-order-pay>`;

/** The Pay window of a reopened bill that owes money. */
@customElement("dashboard-order-pay")
export class OrderPay extends LitElement {
  static override styles = [baseStyles, moneyStyles];

  @property({ attribute: false }) balance!: OrderMoney;
  @property({ attribute: false }) bill = "";
  @property({ attribute: false }) busy = false;
  @property({ attribute: false }) refusal = "";
  @property({ attribute: false }) host!: PayHost;
  @state() private draft: PayDraft = { typed: null, way: "", drawer: "" };
  @state() private attempted = false;
  #scope?: ReturnType<typeof draftScopeFor<PayDraft>>;
  #tipOffered = false;

  override connectedCallback() {
    super.connectedCallback();
    const { drawers = [] } = this.balance;
    const drawer = drawers.length === 1 ? drawers[0]!.id : readRefundDrawer(drawers);
    this.draft = { ...this.draft, drawer: drawer ?? "" };
    this.#scope = draftScopeFor<PayDraft>(this, {
      id: this,
      current: () => this.draft,
      snapshot: (draft) => ({ ...draft }),
      equal: sameDraft,
      restore: (draft) => {
        this.draft = draft;
      },
    });
  }

  override disconnectedCallback() {
    this.#scope?.scope.dispose();
    super.disconnectedCallback();
  }

  override willUpdate() {
    this.#tipOffered ||= !!this.balance.tipToUse;
  }

  override updated(changed: PropertyValues<this>) {
    if (changed.get("busy") && !this.busy && this.#read().drawerGone)
      void this.updateComplete.then(() => this.renderRoot.querySelector("wt-combobox")?.focus());
  }

  readonly #beforeClose = async (reason: LeaveReason) =>
    !this.busy &&
    (!this.#scope?.coordinator ||
      (await this.#scope.coordinator.request({ scopes: [this], reason, proceed() {} })) ===
        "proceeded");

  #change(change: Partial<PayDraft>) {
    this.draft = { ...this.draft, ...change };
    this.host.edited();
  }

  #read() {
    const { outstanding, tipToUse: tip, drawers = [] } = this.balance;
    const { typed, drawer } = this.draft;
    const tipGone = this.#tipOffered && !tip && !this.busy;
    const chosen = tipGone && this.draft.way === "tip" ? "" : this.draft.way;
    const way = this.#tipOffered ? chosen : "cash";
    const requested = typedMoney(typed ?? outstanding);
    const cents = requested ? stringToCents(requested) : 0;
    const asked = cents > 0 && cents <= stringToCents(outstanding) ? requested : null;
    const listed = drawers.some(({ id }) => id === drawer);
    return {
      outstanding,
      drawers,
      tip,
      tipGone,
      way,
      amount: asked && tip && way === "tip" ? refundMaximum(tip, asked) : asked,
      drawer: listed ? drawer : "",
      drawerGone: way === "cash" && !!drawers.length && !!drawer && !listed,
    };
  }

  #send() {
    const { outstanding, drawers, way, amount, drawer } = this.#read();
    const missing = !amount
      ? "wt-price-input"
      : !way
        ? "wt-choice-tile"
        : way === "cash" && drawers.length && !drawer
          ? "wt-combobox"
          : null;
    if (missing) {
      this.attempted = true;
      this.renderRoot.querySelector<HTMLElement>(missing)!.focus();
      return;
    }
    this.attempted = true;
    const payment = {
      submissionId: crypto.randomUUID(),
      amount: amount!,
      expectedEdit: this.balance.edit!,
    };
    this.host.send(
      way === "tip"
        ? { change: "tip", payment: { ...payment, outstanding } }
        : { change: "cash", payment: { ...payment, ...(drawer && { drawer }) } },
    );
  }

  override render() {
    const { outstanding, drawers, tip, tipGone, way, amount, drawer, drawerGone } = this.#read();
    const { typed } = this.draft;
    const { busy } = this;
    const attempted = this.attempted && !busy;
    const locale = currentLocale();
    const words = billMoneyWords(locale);
    const money = (value: string) => formatMoney(value, locale);
    const left = amount ? subtractDecimal(decimal(outstanding), decimal(amount)) : "0.00";
    const asksDrawer = !!drawers.length;
    const incomplete = !amount || !way || (way === "cash" && asksDrawer && !drawer);
    const { field } = amountField({
      name: "amount",
      label: t("sales.amount"),
      required: true,
      locale,
      value: typed ?? outstanding,
      disabled: busy,
      error:
        amount || !attempted
          ? ""
          : typed === ""
            ? EMPTY_REQUIRED
            : fill(words["bill_refund.amount_invalid"], { amount: money(outstanding) }),
      change: (event) => this.#change({ typed: event.detail.value }),
    });
    const ways = [
      {
        id: "cash",
        name: words["tender.cash"],
        most: outstanding,
        choose: () => this.#change({ way: "cash" }),
      },
      ...(this.#tipOffered
        ? [
            {
              id: "tip",
              name: words["bill_pay.tip"],
              most: tip,
              reason: tipGone ? codeMessage("bill.changed") : undefined,
              choose: () => this.#change({ way: "tip" }),
            },
          ]
        : []),
    ];
    return html`<wt-dialog
      form-width
      .open=${true}
      heading=${label("orders.detail.pay_title", { amount: money(outstanding), bill: this.bill })}
      .beforeClose=${this.#beforeClose}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.host.close();
      }}
    >
      <div class="body-step">
        ${field}
        <div
          ?data-cash-room=${asksDrawer && way !== "cash"}
          style=${styleMap({ "--ways": String(ways.length) })}
        >
          ${wayLines(ways, way, locale, {
            label: words["payment.money_to"],
            busy,
            invalid: attempted && !way,
            requiredLabel: "",
            afterCash:
              way === "cash" && asksDrawer
                ? cashFrom({
                    locale,
                    drawers,
                    value: drawer,
                    busy,
                    attempted,
                    unavailable: drawerGone,
                    drawerLabel: words["payment.cash_to"],
                    choose: (id) => this.#change({ drawer: id }),
                  })
                : undefined,
          })}
        </div>
      </div>
      ${refundFooter(
        html`<wt-form-actions .error=${drawerGone ? "" : this.refusal}>
          <p data-left-room slot="above">
            ${stringToCents(left) > 0 ? fill(words["bill_pay.left"], { amount: money(left) }) : "\u00a0"}
          </p>
          <wt-button
            slot="cancel"
            variant="secondary"
            .disabled=${busy}
            @click=${() => this.renderRoot.querySelector("wt-dialog")!.requestClose("cancel")}
            >${t("action.cancel")}</wt-button
          >
          <wt-button
            variant="primary"
            .loading=${busy}
            .disabled=${attempted && incomplete}
            @click=${this.#send}
            >${
              way !== "tip"
                ? fill(words["bill_pay.amount_pay"], { amount: amount ? money(amount) : "" }).trim()
                : amount
                  ? fill(words["use_tip.submit"], { amount: money(amount) })
                  : words["use_tip.title"]
            }</wt-button
          >
        </wt-form-actions>`,
      )}
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-order-pay": OrderPay;
  }
}
