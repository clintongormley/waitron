import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  addDecimal,
  compareDecimal,
  decimal,
  formatMoney,
  MONEY_SCALE,
  negateDecimal,
  toScale,
} from "@waitron/shared";
import { baseStyles } from "@waitron/ui";
import { formMessage, formMessageStyles } from "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-course-heading.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { trackDialog } from "./track-dialog.js";
import { quantityText } from "./dish-format.js";
import { priceComingOff, priceWasStyles } from "./price-was.js";
import { RowQuantities } from "./row-quantities.js";
import { quantityCell, rowQuantity, rowTextStyles } from "./row-text.js";
import { clockTime, currentLocale, fill, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import type { CloseDish, CloseGroup, CloseWithoutPayingView } from "../api/client.js";

type GroupName = "served" | "sent" | "held";

/** The words this screen gives a refusal; `bill.payments_received` speaks of merging elsewhere. */
const REFUSALS: Readonly<Record<string, StringKey>> = {
  "bill.served_dishes_paid": "close_without_paying.served_dishes_paid",
  "bill.changed": "close_without_paying.changed",
  "bill.payments_received": "close_without_paying.payments_received",
  "bill.receipt_not_reducible": "close_without_paying.receipt_not_reducible",
};

const money = (amount: string) => formatMoney(amount, currentLocale());
const isAboveZero = (amount: string) => compareDecimal(decimal(amount), decimal("0")) > 0;
const rowKey = ({ lineId, name, quantity, amount }: CloseDish) =>
  `${lineId ?? name}|${quantity}|${amount}`;

/** Which of `dishes` the replaced view's group had no row left for: counted, not looked up, so a
 * second identical row is changed too. */
function unmatched(dishes: CloseDish[], earlier: CloseDish[]): boolean[] {
  const left = new Map<string, number>();
  for (const dish of earlier) left.set(rowKey(dish), (left.get(rowKey(dish)) ?? 0) + 1);
  return dishes.map((dish) => {
    const count = left.get(rowKey(dish)) ?? 0;
    left.set(rowKey(dish), count - 1);
    return count <= 0;
  });
}

/** What a cancel gives back: the money paid and the tips. */
const refundOf = (view: CloseWithoutPayingView) =>
  toScale(addDecimal(decimal(view.paid), decimal(view.tips)), MONEY_SCALE);

/** The box's refusal, or the till's own: it offers no cancel of a bill with no receipt that holds
 * money. */
function viewRefusal(view: CloseWithoutPayingView | null): string | null {
  if (view === null) return null;
  if (view.refusal !== null) return view.refusal.code;
  return view.ending === "cancel" && view.receipt === null && isAboveZero(refundOf(view))
    ? "bill.payments_received"
    : null;
}

/** The bold last total: Unpaid, or Refund on a cancel holding money; none on a cancel holding none. */
function bottomLine(view: CloseWithoutPayingView): { label: StringKey; amount: string } | null {
  if (view.ending === "unpaid")
    return {
      label: "close_without_paying.total_unpaid",
      amount: isAboveZero(view.unpaid) ? view.unpaid : "0.00",
    };
  const refund = refundOf(view);
  return isAboveZero(refund)
    ? { label: "close_without_paying.total_refund", amount: refund }
    : null;
}

/** Close without paying: what stays on the bill and what comes off, read-only, with one button
 * whose ending the box decided. */
@customElement("till-close-without-paying")
export class TillCloseWithoutPaying extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    rowTextStyles,
    priceWasStyles,
    css`
      .body {
        display: flex;
        flex-direction: column;
        padding-block: var(--wt-space-3) var(--wt-space-5);
      }

      .status,
      .group-note {
        margin: 0;
        padding-inline: var(--wt-space-4);
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
      }

      .status {
        padding-block-end: var(--wt-space-2);
      }

      wt-course-heading {
        padding-inline: var(--wt-space-4);
      }

      .group + .group wt-course-heading {
        margin-block-start: var(--wt-space-4);
      }

      .course-name {
        color: var(--wt-color-text);
      }

      .group-detail {
        font-weight: var(--wt-font-weight-medium);
        color: var(--wt-color-text-muted);
      }

      .served-check {
        vertical-align: middle;
        margin-inline-end: var(--wt-space-2);
        color: var(--wt-color-success);
      }

      .group-total {
        font-variant-numeric: tabular-nums;
        font-weight: var(--wt-font-weight-bold);
        white-space: nowrap;
      }

      .coming-off .group-total {
        color: var(--wt-color-text-muted);
        font-weight: var(--wt-font-weight-medium);
      }

      .group-note {
        padding-block-end: var(--wt-space-2);
      }

      ul {
        margin: 0;
        padding: 0;
        list-style: none;
        border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
      }

      .dish {
        display: grid;
        grid-template-columns: fit-content(40%) minmax(0, 1fr) auto;
        align-items: baseline;
        padding: var(--wt-space-3) var(--wt-space-4);
      }

      .dish + .dish {
        border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
      }

      .dish > .row-qty {
        ${quantityCell}
      }

      .coming-off .row-qty,
      .coming-off .row-name {
        font-weight: var(--wt-font-weight-normal);
        color: var(--wt-color-text-muted);
      }

      .totals {
        margin: var(--wt-space-4) var(--wt-space-4) 0;
        padding-block-start: var(--wt-space-2);
        border-block-start: calc(2 * var(--wt-field-line-width)) solid var(--wt-color-text);
      }

      .totals div {
        display: flex;
        justify-content: space-between;
        gap: var(--wt-space-4);
        padding-block: var(--wt-space-1);
        color: var(--wt-color-text-muted);
      }

      .totals dt {
        overflow-wrap: anywhere;
      }

      .totals dd {
        margin: 0;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }

      .dish[data-changed],
      .totals .bottom-line[data-changed] {
        background: var(--wt-color-surface-lifted);
      }

      .totals .bottom-line[data-changed] {
        margin-inline: calc(-1 * var(--wt-space-2));
        padding-inline: var(--wt-space-2);
        border-radius: var(--wt-radius-sm);
      }

      .totals .bottom-line {
        font-size: var(--wt-font-size-xl);
        font-weight: var(--wt-font-weight-bold);
        color: var(--wt-color-text);
      }

      wt-foot-button-bar {
        --wt-foot-padding-inline: var(--wt-space-3);
      }

      .corrected-receipt {
        margin: 0;
        text-align: center;
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
      }

      wt-button.back {
        flex: 1 1 0;
      }

      wt-button.main {
        flex: 2 1 0;
      }
    `,
  ];

  @property({ attribute: false }) view: CloseWithoutPayingView | null = null;
  /** The bill's name, or the Counter order's number, that the back action returns to. */
  @property() backLabel = "";
  /** The bill's name as the cancel button says it: "Cancel Bill 1". */
  @property() billName = "";
  /** A request's refusal: said in red, the button left live. The box's own refusal, in the view,
   * is said when there is none and makes the button unavailable. */
  @property() refusal: string | null = null;
  /** The view was read again after someone else changed the bill. */
  @property({ type: Boolean }) changed = false;
  /** The view someone else's change replaced: rows and the bottom line it differs by are tinted. */
  @property({ attribute: false }) replaced: CloseWithoutPayingView | null = null;
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) panelInset = 0;

  @state() private active = true;

  constructor() {
    super();
    new RowQuantities(this);
  }

  #emit(type: "back" | "confirm"): void {
    this.dispatchEvent(new CustomEvent(type));
  }

  #back(): void {
    if (!this.busy) this.#emit("back");
  }

  #closed(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || !this.active) return;
    this.active = false;
    this.#emit("back");
  }

  #confirm(): void {
    if (this.busy || viewRefusal(this.view) !== null) return;
    this.#emit("confirm");
  }

  #status(view: CloseWithoutPayingView): string {
    if (view.receipt !== null) {
      const { number, issuedAt, printedAt } = view.receipt;
      return fill(
        t(
          printedAt === null
            ? "close_without_paying.receipt_issued"
            : "close_without_paying.receipt",
        ),
        { number, time: clockTime(Date.parse(printedAt ?? issuedAt)) },
      );
    }
    if (view.payments.length === 0) return "";
    const methods = new Set(view.payments.map(({ method }) => method));
    const only = methods.size === 1 ? [...methods][0] : undefined;
    const key =
      only === "card"
        ? "close_without_paying.paid_by_card"
        : only === "cash"
          ? "close_without_paying.paid_by_cash"
          : "close_without_paying.paid_status";
    return fill(t(key), { amount: money(view.paid) });
  }

  #dish(dish: CloseDish, comingOff: boolean, changed: boolean): TemplateResult {
    const priced = dish.amount === null ? nothing : dish.amount;
    const price =
      priced === nothing
        ? nothing
        : comingOff && !dish.chargeKept
          ? priceComingOff(decimal(priced), "row-price")
          : html`<span class="row-price">${money(priced)}</span>`;
    return html`<li class="dish" data-dish data-changed=${changed ? "" : nothing}>
      ${rowQuantity(quantityText(dish.quantity), false)}<span class="row-text"
        ><span class="row-name">${dish.name}</span></span
      >${price}
    </li>`;
  }

  #group(name: GroupName, group: CloseGroup, cancelSlip: boolean): TemplateResult | typeof nothing {
    if (group.dishes.length === 0) return nothing;
    const comingOff = name !== "served";
    const total = comingOff ? negateDecimal(decimal(group.total)) : group.total;
    const earlier = this.replaced?.[name].dishes;
    const changed = earlier === undefined ? [] : unmatched(group.dishes, earlier);
    return html`<section class="group ${comingOff ? "coming-off" : ""}" data-group=${name}>
      <wt-course-heading level="2"
        >${
          comingOff
            ? nothing
            : html`<wt-icon class="served-check" name="check" aria-hidden="true"></wt-icon>`
        }<span class="course-name">${t(`close_without_paying.${name}`)}</span
        ><span class="group-detail">
          ·
          ${t(comingOff ? "close_without_paying.comes_off" : "close_without_paying.served_stays")}</span
        ><span slot="end" class="group-total">${money(total)}</span></wt-course-heading
      >
      ${
        cancelSlip
          ? html`<p class="group-note" data-cancel-slip>
              ${t("close_without_paying.cancel_slip")}
            </p>`
          : nothing
      }
      <ul>
        ${group.dishes.map((dish, index) => this.#dish(dish, comingOff, changed[index] === true))}
      </ul>
    </section>`;
  }

  #totals(view: CloseWithoutPayingView): TemplateResult | typeof nothing {
    const bottom = bottomLine(view);
    if (bottom === null) return nothing;
    const was = this.replaced === null ? undefined : bottomLine(this.replaced);
    const changed =
      was !== undefined && (was?.label !== bottom.label || was.amount !== bottom.amount);
    const paid = isAboveZero(view.paid);
    const row = (label: StringKey, amount: string) =>
      html`<div>
        <dt>${t(label)}</dt>
        <dd>${money(amount)}</dd>
      </div>`;
    return html`<dl class="totals" data-totals>
      ${
        view.ending === "cancel"
          ? html`${paid ? row("close_without_paying.total_paid", view.paid) : nothing}
            ${isAboveZero(view.tips) ? row("bill_pay.tip", view.tips) : nothing}`
          : paid
            ? html`${row("close_without_paying.total_served", view.served.total)}
              ${row("close_without_paying.total_paid", negateDecimal(decimal(view.paid)))}`
            : nothing
      }
      <div class="bottom-line" data-changed=${changed ? "" : nothing}>
        <dt>${t(bottom.label)}</dt>
        <dd>${money(bottom.amount)}</dd>
      </div>
    </dl>`;
  }

  #mainLabel(view: CloseWithoutPayingView): string {
    if (view.ending === "cancel")
      return isAboveZero(refundOf(view))
        ? fill(t("close_without_paying.cancel_refund"), { amount: money(refundOf(view)) })
        : fill(t("close_without_paying.cancel"), { bill: this.billName });
    return isAboveZero(view.unpaid)
      ? fill(t("close_without_paying.record"), { amount: money(view.unpaid) })
      : t("close_without_paying.record_nothing");
  }

  #refusalText(code: string | null): string {
    if (code !== null) {
      const own = REFUSALS[code];
      return own === undefined ? codeMessage(code) : t(own);
    }
    return this.changed ? t("close_without_paying.changed") : "";
  }

  #foot(view: CloseWithoutPayingView | null): TemplateResult {
    const code = this.refusal ?? viewRefusal(view);
    const said = this.#refusalText(code);
    const withBack = said !== "";
    return html`<wt-foot-button-bar slot="footer" layout=${withBack ? "row" : nothing}>
      ${withBack ? formMessage(said, "message") : nothing}
      ${
        code === null && view?.correctedReceiptPrints
          ? html`<p slot="message" class="corrected-receipt" data-corrected-receipt>
              ${t("close_without_paying.corrected_receipt")}
            </p>`
          : nothing
      }
      ${
        withBack
          ? html`<wt-button
              class="back"
              variant="secondary"
              data-close-back
              .disabled=${this.busy}
              @click=${() => this.#back()}
              >${t("action.back")}</wt-button
            >`
          : nothing
      }
      ${
        view === null
          ? nothing
          : html`<wt-button
              class="main"
              variant=${view.ending === "cancel" ? "danger" : "primary"}
              data-close-confirm
              .loading=${this.busy}
              .disabled=${this.busy || viewRefusal(view) !== null}
              @click=${() => this.#confirm()}
              >${this.#mainLabel(view)}</wt-button
            >`
      }
    </wt-foot-button-bar>`;
  }

  override render() {
    const view = this.view;
    const title = t("close_without_paying.title");
    const status = view === null ? "" : this.#status(view);
    return html`<wt-dialog
      ${trackDialog()}
      full-screen
      .panelInset=${this.panelInset}
      .open=${this.active}
      .ariaLabel=${title}
      .dismissible=${!this.busy}
      @wt-close=${(event: Event) => this.#closed(event)}
    >
      <wt-full-screen-panel .bodyLabel=${title}>
        <wt-top-bar
          slot="header"
          wrap-heading
          .heading=${title}
          .backLabel=${this.backLabel}
          .backDisabled=${this.busy}
          @wt-back=${() => this.#back()}
        ></wt-top-bar>
        ${
          view === null
            ? nothing
            : html`<div class="body">
                ${status === "" ? nothing : html`<p class="status" data-close-status>${status}</p>`}
                ${this.#group("served", view.served, false)}
                ${this.#group("sent", view.sent, view.sent.cancelSlip)}
                ${this.#group("held", view.held, false)} ${this.#totals(view)}
              </div>`
        }
        ${this.#foot(view)}
      </wt-full-screen-panel>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-close-without-paying": TillCloseWithoutPaying;
  }
}
