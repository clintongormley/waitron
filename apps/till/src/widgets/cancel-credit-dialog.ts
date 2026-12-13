import { recoveryLink, recoveryRefusalText } from "./recovery-refusal.js";
import { LitElement, css, html, nothing, unsafeCSS, type PropertyValues } from "lit";
import { live } from "lit/directives/live.js";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, focusFirstInvalid, submitOnEnter, leaveCoordinatorFor } from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason, WtDialog } from "@waitron/ui";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import { trackDialog } from "./track-dialog.js";
import { fill, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { REASON_MAX, isTakePaymentRefusal, type DialogRefusal } from "../state/bill-payment.js";
import type { MealEndUnservedDish, PartyBill } from "../api/floor-api.js";
import type { CancelFiled } from "../api/orders-api.js";
import type { TillApi } from "../api/client.js";
import type { StaffMember } from "../api/device-session-api.js";
import {
  reopenUnservedText,
  servableDishes,
  serveListed,
  unservedDishText,
} from "./dish-format.js";
import { PHONE_WIDTH } from "./chooser-styles.js";
import { checkWords, type ListedDiscount } from "../state/discount-check-words.js";
import { MediaQueryController } from "@waitron/ui";

/** `split` also puts the bill's dishes on a new bill. */
export type CancelCreditMode = "cancel" | "split";

/** A cancelled bill: what was filed for its receipt, and the corrective's number once a read of the
 * bills names it. `creditedElsewhere` is a split that found the bill already credited and no open
 * bill reopened from it. `paid`: the reopened bill's payments covered it exactly, so it was issued
 * and settled. */
export interface CancelCreditDone {
  filed: CancelFiled;
  corrective: string | null;
  creditedElsewhere?: boolean;
  paid?: boolean;
}

/** A dish `bill.served_dishes` names as served or charged. */
export type ServedDish = Omit<MealEndUnservedDish, "released">;

/** A refusal; `bill.unserved_dishes`, and a stop's `bill.below_advances` or
 * `adjustment.no_longer_applies`, carry the dishes listed, and `canStop` when Reopen bill may stop
 * them instead; `bill.served_dishes` carries `served`. */
export interface CancelCreditRefusal extends DialogRefusal {
  /** The permission an `authorization.not_permitted` names. */
  permission?: string;
  /** The discounts an `adjustment.no_longer_applies` names. */
  discounts?: readonly ListedDiscount[];
  dishes?: readonly MealEndUnservedDish[];
  canStop?: boolean;
  served?: readonly ServedDish[];
}

/** `cancel-credit-continue`'s detail: `stopUnserved` when Stop these dishes and reopen was pressed. */
export interface CancelCreditContinue {
  reason: string;
  stopUnserved?: true;
}

const STOP_REFUSALS: ReadonlySet<string> = new Set([
  "bill.below_advances",
  "adjustment.no_longer_applies",
]);

/** The refusal the dialog shows for `error`, keeping `bill.unserved_dishes`' dishes and `canStop`,
 * and `bill.served_dishes`' dishes. A stop refused as `bill.below_advances` or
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
  if (!Array.isArray(dishes)) return refusal;
  if (refusal.code === "bill.served_dishes") return { ...refusal, served: dishes as ServedDish[] };
  if (refusal.code !== "bill.unserved_dishes") return refusal;
  return { ...refusal, dishes: dishes as MealEndUnservedDish[], canStop: canStop === true };
}

/** Who may approve a cancel refused for `permission`: `sale.void`'s holders, else `sale.rectify`'s. */
export function cancelCreditApprovers(
  api: Pick<TillApi, "listUnpaidDepartureAuthorizers" | "listCancelCreditAuthorizers">,
  permission: string | undefined,
  signal: AbortSignal,
): Promise<StaffMember[]> {
  return permission === "sale.void"
    ? api.listUnpaidDepartureAuthorizers({ signal })
    : api.listCancelCreditAuthorizers({ signal });
}

/** Whether a reopen that got no answer, finding the printed bill credited, was credited some other
 * way: no open bill names it as the bill it was reopened from. */
export function creditedElsewhere(
  sent: { mode: CancelCreditMode; workingOrderId: string },
  bills: readonly Pick<PartyBill, "status" | "reopenedFrom">[],
): boolean {
  return (
    sent.mode === "split" &&
    !bills.some((row) => row.status === "open" && row.reopenedFrom === sent.workingOrderId)
  );
}

const REFUSALS: Record<string, StringKey> = {
  network: "cancel_credit.unconfirmed",
  approvers: "cancel_credit.approvers_failed",
  "bill.payments_received": "cancel_credit.refused_payments",
  "order.payment_in_flight": "cancel_credit.refused_payment_in_flight",
};

/** A refusal's wording on a full invoice, where it says receipt on a receipt. */
const FULL_INVOICE: Partial<Record<StringKey, StringKey>> = {
  "cancel_credit.refused_payments": "cancel_credit.refused_payments_full",
};

const TEXT = {
  cancel: {
    title: "cancel_credit.title",
    confirm: "cancel_credit.confirm",
    refusals: {
      ...REFUSALS,
      "authorization.not_permitted": "cancel_credit.refused_not_permitted",
    },
  },
  split: {
    title: "split.title",
    confirm: "split.confirm",
    refusals: {
      ...REFUSALS,
      network: "split.unconfirmed",
      "bill.payments_received": "split.refused_payments",
      "bill.left_unpaid": "split.refused_left_unpaid",
      "bill.not_at_table": "split.refused_not_at_table",
      "bill.not_issued": "split.refused_not_issued",
      "bill.unserved_dishes": "split.unserved",
    },
  },
} satisfies Record<
  CancelCreditMode,
  Record<"title" | "confirm", StringKey> & { refusals: Record<string, StringKey> }
>;

/** Whether Reopen bill's question has words of its own for a refusal `code`. */
export function splitWords(code: string): boolean {
  return Object.hasOwn(TEXT.split.refusals, code) || code === "authorization.not_permitted";
}

@customElement("till-cancel-credit-dialog")
export class TillCancelCreditDialog extends LitElement {
  static override styles = [
    baseStyles,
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

      .muted {
        color: var(--wt-color-text-muted);
      }

      .unserved {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        padding: var(--wt-space-2) var(--wt-space-3);
        border: 1px solid var(--wt-color-danger);
        border-radius: var(--wt-radius-md);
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

  @property({ attribute: false }) mode: CancelCreditMode = "cancel";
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

  @state() private reason = "";
  @state() private attempted = false;
  @state() private shownRefusal: CancelCreditRefusal | null = null;

  @state() private active = true;
  readonly #phone = new MediaQueryController(this, PHONE_WIDTH);
  #scope?: DraftScope<string>;
  #leave?: LeaveCoordinator;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("refusal")) this.shownRefusal = this.refusal;
    if (this.done !== null) {
      this.showResult(this.done);
      return;
    }
    if (!this.active || this.#scope || this.mode === "split") return;
    this.#leave = leaveCoordinatorFor(this);
    this.#scope = this.#leave?.register<string>({
      id: this,
      current: () => this.reason,
      snapshot: (value) => value,
      equal: (a, b) => a.trim() === b.trim(),
      restore: (value) => (this.reason = value),
    });
    this.#scope?.commit("");
  }

  override updated(changed: PropertyValues<this>): void {
    if (
      changed.has("refusal") &&
      this.active &&
      !this.busy &&
      this.done === null &&
      this.mode !== "split" &&
      this.#refusalOnReason()
    )
      void focusFirstInvalid(this.renderRoot);
  }

  showResult(done: CancelCreditDone): void {
    this.done = done;
    this.#scope?.commit(this.reason);
    this.#scope?.dispose();
    this.#scope = undefined;
  }

  #ownError(): string | null {
    if (this.mode === "split") return null;
    const reason = this.reason.trim();
    if (reason === "") return t("cancel_credit.reason_invalid");
    if (reason.length > REASON_MAX) return t("cancel_credit.reason_long");
    return null;
  }

  #refusalOnReason(): boolean {
    const refusal = this.shownRefusal;
    return refusal?.code === "working_order.reason_required" || refusal?.field === "reason";
  }

  #reasonError(own: string | null): string | null {
    if (own !== null) return own;
    return this.#refusalOnReason() ? t("cancel_credit.reason_invalid") : null;
  }

  #refusalText(refusal: CancelCreditRefusal): string {
    const recovery = recoveryRefusalText(refusal);
    if (recovery !== null) return recovery;
    // Reopen bill asks no approver, so only Take payments has words of its own.
    if (this.mode === "split" && refusal.code === "authorization.not_permitted")
      return isTakePaymentRefusal(refusal)
        ? t("take_payment.not_permitted")
        : codeMessage("server.internal");
    if (refusal.code === "adjustment.no_longer_applies" && refusal.discounts?.length)
      return refusal.discounts
        .map((one) => checkWords({ why: "cut_down", ...one }, null, null).sentence)
        .join(" ");
    const refusals: Record<string, StringKey> = TEXT[this.mode].refusals;
    if (!Object.hasOwn(refusals, refusal.code)) return codeMessage(refusal.code);
    const key = refusals[refusal.code]!;
    return t(this.customer === null ? key : (FULL_INVOICE[key] ?? key));
  }

  #bottomMessage(): string {
    const refusal = this.shownRefusal;
    if (refusal === null || this.#refusalOnReason()) return "";
    if (refusal.served !== undefined) return "";
    if (refusal.code === "bill.unserved_dishes" && refusal.dishes !== undefined) return "";
    return this.#refusalText(refusal);
  }

  #emit(type: string, detail: unknown = {}): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  async #continue(): Promise<void> {
    if (!this.isConnected || !this.active || this.busy || this.done !== null) return;
    if (this.#listsDishes()) return;
    this.attempted = true;
    this.shownRefusal = null;
    if (this.#ownError() !== null) {
      await this.updateComplete;
      await focusFirstInvalid(this.shadowRoot!);
      return;
    }
    this.#emit("cancel-credit-continue", { reason: this.reason.trim() });
  }

  #onInput(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    if (!this.isConnected || !this.active || this.busy || this.done !== null) return;
    this.reason = event.detail.value;
    this.#scope?.changed();
    if (this.#refusalOnReason()) this.shownRefusal = null;
  }

  #cancel(): void {
    if (!this.isConnected || !this.active || this.busy) return;
    if (this.#scope) {
      void this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.requestClose("navigation");
      return;
    }
    this.#closed();
  }

  #closed(event?: Event): void {
    event?.stopPropagation();
    if (event && event.target !== event.currentTarget) return;
    if (!this.isConnected || !this.active) return;
    this.active = false;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#emit("cancel-credit-close");
  }

  #doneText(done: CancelCreditDone): string {
    if (this.mode === "split" && done.paid === true)
      return this.customer === null
        ? t("split.done_paid")
        : fill(t("split.done_paid_full"), { customer: this.customer });
    if (this.mode === "split" && done.creditedElsewhere)
      return t(
        this.customer === null ? "split.credited_elsewhere" : "split.credited_elsewhere_full",
      );
    if (this.customer !== null) {
      const [numbered, unnumbered] =
        this.mode === "split"
          ? (["split.done_full", "split.done_full_unnumbered"] as const)
          : (["cancel_credit.done_full", "cancel_credit.done_full_unnumbered"] as const);
      return done.corrective === null
        ? fill(t(unnumbered), { customer: this.customer })
        : fill(t(numbered), { number: done.corrective, customer: this.customer });
    }
    if (this.mode === "split") return t("split.done");
    if (done.filed === "corrective")
      return done.corrective === null
        ? t("cancel_credit.done_unnumbered")
        : fill(t("cancel_credit.done"), { number: done.corrective });
    return this.invoiceNumber === null
      ? t("cancel_credit.voided_unnumbered")
      : fill(t("cancel_credit.voided"), { number: this.invoiceNumber });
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
    return this.#unservedShown() !== null || this.shownRefusal?.served !== undefined;
  }

  #servedBody(dishes: readonly ServedDish[]) {
    const words = this.customer === null ? "cancel_credit.served" : "cancel_credit.served_full";
    return html`<div class="unserved" role="alert" data-cancel-credit-served>
      <span>${t(words)}</span>
      <ul>
        ${dishes.map((dish) => html`<li data-served-dish>${unservedDishText(dish)}</li>`)}
      </ul>
    </div>`;
  }

  #unservedBody(dishes: readonly MealEndUnservedDish[]) {
    const servable = servableDishes(dishes, this.canMarkServed);
    const canStop = this.shownRefusal?.canStop === true;
    const notice = !this.canMarkServed
      ? t("split.unserved_no_mark")
      : servable.length === dishes.length
        ? t("split.unserved")
        : t("split.unserved_held");
    return html`<div class="unserved" role="alert" data-split-unserved>
      <span>${notice}</span>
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
    this.#emit("cancel-credit-continue", { reason: "", stopUnserved: true });
  }

  #markServed(dishes: readonly MealEndUnservedDish[]): void {
    if (!this.isConnected || !this.active || this.busy || this.done !== null) return;
    this.#emit("split-mark-served", { items: serveListed(dishes) });
  }

  #reasonField(fieldError: string | null) {
    return html`<wt-input
      name="reason"
      autocomplete="off"
      .disabled=${this.busy}
      .label=${t("cancel_credit.reason")}
      .value=${live(this.reason)}
      .required=${true}
      .error=${fieldError ?? ""}
      @wt-change=${(event: CustomEvent<{ value: string }>) => this.#onInput(event)}
      @keydown=${(event: KeyboardEvent) =>
        submitOnEnter(
          event,
          this.shadowRoot!.querySelector<HTMLElement>("[data-cancel-credit-confirm]"),
        )}
    ></wt-input>`;
  }

  #scopeText(): string {
    if (this.forPayment && this.invoiceNumber !== null) {
      const number = this.invoiceNumber;
      return this.customer === null
        ? fill(t("split.payment_scope"), { number })
        : fill(t("split.payment_scope_full"), { number, customer: this.customer });
    }
    const split = this.mode === "split";
    if (this.customer === null) return t(split ? "split.scope" : "cancel_credit.scope");
    return fill(t(split ? "split.scope_full" : "cancel_credit.scope_full"), {
      customer: this.customer,
    });
  }

  #formBody() {
    const own = this.attempted ? this.#ownError() : null;
    const fieldError = this.#reasonError(own);
    const unserved = this.#unservedShown();
    const served = this.shownRefusal?.served;
    const unservedInFooter =
      unserved !== null &&
      this.forPayment &&
      !this.canMarkServed &&
      this.shownRefusal?.canStop !== true;
    const error = unservedInFooter ? reopenUnservedText(unserved) : this.#bottomMessage();
    return html`<div class="body">
      <p data-cancel-credit-scope ?data-refusal-steps=${this.mode === "split"}>
        ${this.#scopeText()}
      </p>
      ${this.mode === "split" ? nothing : this.#reasonField(fieldError)}
      ${unserved === null || unservedInFooter ? nothing : this.#unservedBody(unserved)}
      ${served === undefined ? nothing : this.#servedBody(served)}
      ${
        this.mode === "split"
          ? nothing
          : html`<p class="muted" data-cancel-credit-next>
              ${t(this.customer === null ? "cancel_credit.approval_next" : "cancel_credit.approval_full")}
            </p>`
      }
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
          .disabled=${this.busy || own !== null || this.#listsDishes()}
          @click=${() => void this.#continue()}
        >
          ${t(TEXT[this.mode].confirm)}
        </wt-button>
      </wt-form-actions>
    </div>`;
  }

  override render() {
    return html`<wt-dialog
      ${trackDialog()}
      .open=${this.active}
      .panelInset=${this.panelInset}
      .beforeClose=${this.#scope ? this.#beforeClose : undefined}
      .heading=${
        this.mode === "split" && this.placeName !== null
          ? fill(t("split.title_named"), { place: this.placeName })
          : t(TEXT[this.mode].title)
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
