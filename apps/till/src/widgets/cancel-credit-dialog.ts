import { recoveryLink, recoveryRefusalText } from "./recovery-refusal.js";
import { LitElement, css, html, nothing, unsafeCSS, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { formMessage, formMessageStyles, baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-form-actions.js";
import { trackDialog } from "./track-dialog.js";
import { fill, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { isTakePaymentRefusal, type DialogRefusal } from "../state/bill-payment.js";
import type { MealEndUnservedDish, PartyBill } from "../api/floor-api.js";
import {
  reopenUnservedText,
  servableDishes,
  serveListed,
  unservedDishText,
} from "./dish-format.js";
import { PHONE_WIDTH } from "./chooser-styles.js";
import { checkWords, type ListedDiscount } from "../state/discount-check-words.js";
import { MediaQueryController } from "@waitron/ui";

/** A reopened bill: the corrective's number once a read of the bills names it.
 * `creditedElsewhere`: the bill was found already credited and no open bill reopened from it.
 * `paid`: the reopened bill's payments covered it exactly, so it was issued and settled. */
export interface CancelCreditDone {
  corrective: string | null;
  creditedElsewhere?: boolean;
  paid?: boolean;
}

/** A refusal; `bill.unserved_dishes`, and a stop's `bill.below_advances` or
 * `adjustment.no_longer_applies`, carry the dishes listed, and `canStop` when Reopen bill may stop
 * them instead. */
export interface CancelCreditRefusal extends DialogRefusal {
  /** The permission an `authorization.not_permitted` names. */
  permission?: string;
  /** The discounts an `adjustment.no_longer_applies` names. */
  discounts?: readonly ListedDiscount[];
  dishes?: readonly MealEndUnservedDish[];
  canStop?: boolean;
}

/** `cancel-credit-continue`'s detail: `stopUnserved` when Stop these dishes and reopen was pressed. */
export interface CancelCreditContinue {
  stopUnserved?: true;
}

const STOP_REFUSALS: ReadonlySet<string> = new Set([
  "bill.below_advances",
  "adjustment.no_longer_applies",
]);

/** The refusal the dialog shows for `error`, keeping `bill.unserved_dishes`' dishes and `canStop`.
 * A stop refused as `bill.below_advances` or
 * `adjustment.no_longer_applies` keeps the dishes the refusal it answered (`listed`) showed, so
 * their choices stay in the window. */
export function cancelCreditRefusalOf(
  error: unknown,
  refusal: DialogRefusal & Pick<CancelCreditRefusal, "discounts">,
  listed: CancelCreditRefusal | null = null,
): CancelCreditRefusal {
  if (STOP_REFUSALS.has(refusal.code) && listed?.dishes !== undefined)
    return { ...refusal, dishes: listed.dishes, canStop: listed.canStop === true };
  const { dishes, canStop } = (error ?? {}) as { dishes?: unknown; canStop?: unknown };
  if (!Array.isArray(dishes) || refusal.code !== "bill.unserved_dishes") return refusal;
  return { ...refusal, dishes: dishes as MealEndUnservedDish[], canStop: canStop === true };
}

/** Whether a reopen that got no answer, finding the printed bill credited, was credited some other
 * way: no open bill names it as the bill it was reopened from. */
export function creditedElsewhere(
  sent: { workingOrderId: string },
  bills: readonly Pick<PartyBill, "status" | "reopenedFrom">[],
): boolean {
  return !bills.some((row) => row.status === "open" && row.reopenedFrom === sent.workingOrderId);
}

const REFUSALS: Record<string, StringKey> = {
  network: "split.unconfirmed",
  "bill.payments_received": "split.refused_payments",
  "order.payment_in_flight": "cancel_credit.refused_payment_in_flight",
  "bill.left_unpaid": "split.refused_left_unpaid",
  "bill.not_at_table": "split.refused_not_at_table",
  "bill.not_issued": "split.refused_not_issued",
  "bill.unserved_dishes": "split.unserved",
};

/** Whether Reopen bill's question has words of its own for a refusal `code`. */
export function splitWords(code: string): boolean {
  return Object.hasOwn(REFUSALS, code) || code === "authorization.not_permitted";
}

@customElement("till-cancel-credit-dialog")
export class TillCancelCreditDialog extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    css`
      .body {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-4);
      }
      /* A short sentence would otherwise narrow the window below the phone's width. */
      @media ${unsafeCSS(PHONE_WIDTH)} {
        .body {
          width: calc(var(--wt-dialog-max-width) - 2 * var(--wt-space-5));
          max-width: 100%;
        }
      }

      p {
        margin: 0;
      }

      [data-cancel-credit-scope] {
        overflow-wrap: anywhere;
        text-wrap: balance;
      }

      .unserved {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
      }
      .unserved .form-message {
        margin-block-start: var(--wt-space-2);
        margin-block-end: var(--wt-space-1);
      }

      .unserved ul {
        margin: 0;
        padding-inline-start: var(--wt-space-4);
      }

      .unserved wt-button {
        align-self: flex-start;
      }
    `,
  ];

  @property({ attribute: false }) canMarkServed = false;
  @property({ type: Boolean }) forPayment = false;
  @property({ attribute: false }) panelInset = 0;
  @property({ attribute: false }) invoiceNumber: string | null = null;
  /** The legal name of the customer a full invoice names; null on a receipt. */
  @property({ attribute: false }) customer: string | null = null;
  @property({ attribute: false }) refusal: CancelCreditRefusal | null = null;
  @property({ attribute: false }) done: CancelCreditDone | null = null;
  @property({ type: Boolean }) busy = false;
  /** The table or the counter a reopen from Find a bill takes the bill to, which the heading
   * names. */
  @property({ attribute: false }) placeName: string | null = null;

  @state() private shownRefusal: CancelCreditRefusal | null = null;

  @state() private active = true;
  readonly #phone = new MediaQueryController(this, PHONE_WIDTH);

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("refusal")) this.shownRefusal = this.refusal;
  }

  showResult(done: CancelCreditDone): void {
    this.done = done;
  }

  #refusalText(refusal: CancelCreditRefusal): string {
    const recovery = recoveryRefusalText(refusal);
    if (recovery !== null) return recovery;
    // Reopen bill asks no approver, so only Take payments has words of its own.
    if (refusal.code === "authorization.not_permitted")
      return isTakePaymentRefusal(refusal)
        ? t("take_payment.not_permitted")
        : codeMessage("server.internal");
    if (refusal.code === "adjustment.no_longer_applies" && refusal.discounts?.length)
      return refusal.discounts
        .map((one) => checkWords({ why: "cut_down", ...one }, null, null).sentence)
        .join(" ");
    if (!Object.hasOwn(REFUSALS, refusal.code)) return codeMessage(refusal.code);
    return t(REFUSALS[refusal.code]!);
  }

  #bottomMessage(): string {
    const refusal = this.shownRefusal;
    if (refusal === null) return "";
    if (refusal.code === "bill.unserved_dishes" && refusal.dishes !== undefined) return "";
    return this.#refusalText(refusal);
  }

  #emit(type: string, detail: unknown = {}): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #continue(): void {
    if (!this.isConnected || !this.active || this.busy || this.done !== null) return;
    if (this.#listsDishes()) return;
    this.shownRefusal = null;
    this.#emit("cancel-credit-continue", {});
  }

  #cancel(): void {
    if (!this.isConnected || !this.active || this.busy) return;
    this.#closed();
  }

  #closed(event?: Event): void {
    event?.stopPropagation();
    if (event && event.target !== event.currentTarget) return;
    if (!this.isConnected || !this.active) return;
    this.active = false;
    this.#emit("cancel-credit-close");
  }

  #doneText(done: CancelCreditDone): string {
    if (done.paid === true)
      return this.customer === null
        ? t("split.done_paid")
        : fill(t("split.done_paid_full"), { customer: this.customer });
    if (done.creditedElsewhere)
      return t(
        this.customer === null ? "split.credited_elsewhere" : "split.credited_elsewhere_full",
      );
    if (this.customer === null) return t("split.done");
    return done.corrective === null
      ? fill(t("split.done_full_unnumbered"), { customer: this.customer })
      : fill(t("split.done_full"), { number: done.corrective, customer: this.customer });
  }

  #doneBody(done: CancelCreditDone) {
    return html`<div class="body">
      <p role="status" data-cancel-credit-done>${this.#doneText(done)}</p>
      <wt-form-actions
        >${recoveryLink(this.shownRefusal)}
        <wt-button variant="primary" data-cancel-credit-finished @click=${() => this.#cancel()}>
          ${t("cancel_credit.done_action")}
        </wt-button>
      </wt-form-actions>
    </div>`;
  }

  #unservedShown(): readonly MealEndUnservedDish[] | null {
    return this.shownRefusal?.dishes ?? null;
  }

  /** A refusal listing its dishes holds the confirm until the window is opened again. */
  #listsDishes(): boolean {
    return this.#unservedShown() !== null;
  }

  #unservedBody(dishes: readonly MealEndUnservedDish[]) {
    const servable = servableDishes(dishes, this.canMarkServed);
    const canStop = this.shownRefusal?.canStop === true;
    const notice = !this.canMarkServed
      ? t("split.unserved_no_mark")
      : servable.length === dishes.length
        ? t("split.unserved")
        : t("split.unserved_held");
    return html`<div class="unserved" data-split-unserved>
      ${canStop ? html`<span data-split-unserved-stop>${t("split.unserved_stop")}</span>` : nothing}
      <span>${t("meal_end.unserved_heading")}</span>
      <ul>
        ${dishes.map((dish) => {
          const name = unservedDishText(dish);
          return html`<li data-unserved-dish>
            ${dish.released ? name : t("split.unserved_dish_held").replace("{dish}", () => name)}
          </li>`;
        })}
      </ul>
      ${formMessage(notice)}
      ${
        servable.length === 0
          ? nothing
          : html`<wt-button
              size="sm"
              data-split-mark-served
              .disabled=${this.busy}
              @click=${() => this.#markServed(servable)}
            >
              ${t("meal_end.mark_served")}
            </wt-button>`
      }
      ${
        canStop
          ? html`<wt-button
              size="sm"
              data-split-stop-unserved
              .disabled=${this.busy}
              @click=${() => this.#stopUnserved()}
            >
              ${t("split.stop_unserved")}
            </wt-button>`
          : nothing
      }
    </div>`;
  }

  #stopUnserved(): void {
    if (!this.isConnected || !this.active || this.busy || this.done !== null) return;
    this.#emit("cancel-credit-continue", { stopUnserved: true });
  }

  #markServed(dishes: readonly MealEndUnservedDish[]): void {
    if (!this.isConnected || !this.active || this.busy || this.done !== null) return;
    this.#emit("split-mark-served", { items: serveListed(dishes) });
  }

  #scopeText(): string {
    if (this.forPayment && this.invoiceNumber !== null) {
      const number = this.invoiceNumber;
      return this.customer === null
        ? fill(t("split.payment_scope"), { number })
        : fill(t("split.payment_scope_full"), { number, customer: this.customer });
    }
    if (this.customer === null) return t("split.scope");
    return fill(t("split.scope_full"), { customer: this.customer });
  }

  #formBody() {
    const unserved = this.#unservedShown();
    const unservedInFooter =
      unserved !== null &&
      this.forPayment &&
      !this.canMarkServed &&
      this.shownRefusal?.canStop !== true;
    const error = unservedInFooter ? reopenUnservedText(unserved) : this.#bottomMessage();
    return html`<div class="body">
      <p data-cancel-credit-scope>${this.#scopeText()}</p>
      ${unserved === null || unservedInFooter ? nothing : this.#unservedBody(unserved)}
      <wt-form-actions ?stacked=${this.#phone.matches} .error=${error}
        >${recoveryLink(this.shownRefusal)}
        <wt-button
          slot="cancel"
          variant="secondary"
          data-cancel-credit-close
          .disabled=${this.busy}
          @click=${() => this.#cancel()}
        >
          ${t(this.forPayment ? "action.back" : "cancel_credit.keep")}
        </wt-button>
        <wt-button
          variant="primary"
          data-cancel-credit-confirm
          .loading=${this.busy}
          .disabled=${this.busy || this.#listsDishes()}
          @click=${() => this.#continue()}
        >
          ${t("split.confirm")}
        </wt-button>
      </wt-form-actions>
    </div>`;
  }

  override render() {
    return html`<wt-dialog
      ${trackDialog()}
      .open=${this.active}
      .panelInset=${this.panelInset}
      .heading=${
        this.placeName !== null
          ? fill(t("split.title_named"), { place: this.placeName })
          : t("split.title")
      }
      .dismissible=${!this.busy}
      @wt-close=${(event: Event) => this.#closed(event)}
    >
      ${this.done === null ? this.#formBody() : this.#doneBody(this.done)}
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-cancel-credit-dialog": TillCancelCreditDialog;
  }
}
