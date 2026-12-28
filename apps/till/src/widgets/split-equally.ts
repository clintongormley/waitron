import { LitElement, css, html, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  MAX_GUEST_COUNT,
  decimal,
  equalShares,
  formatMoney,
  multiplyDecimal,
  type Decimal,
} from "@waitron/shared";
import { baseStyles, type WtButton, type WtTopBar } from "@waitron/ui";
import { formMessage, formMessageStyles } from "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-share-list.js";
import "@waitron/ui/src/components/wt-stepper.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { PaidShare } from "../state/share-run.js";
import { guest, shareRows } from "./share-pay.js";

/** `guests` counts the paid guests too; `amount` is the first unpaid guest's share. */
export interface SplitEquallyStartDetail {
  guests: number;
  amount: string;
}

const money = (amount: string): string => formatMoney(decimal(amount), currentLocale());

const cents = (amount: string): number => Number(multiplyDecimal(decimal(amount), decimal("100")));

/** Split equally: the number of guests with − and +, and every guest's share of what is left. */
@customElement("till-split-equally")
export class TillSplitEqually extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    css`
      .question {
        margin: 0;
        padding: calc(var(--wt-space-4) + var(--wt-space-1) / 2) var(--wt-space-4) 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-md);
        text-align: center;
      }

      .count {
        display: flex;
        justify-content: center;
        padding: var(--wt-space-3) var(--wt-space-4) var(--wt-space-2);
      }

      wt-share-list {
        margin-block: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
      }
    `,
  ];

  @property() billName = "";
  /** What is left to divide: the bill less what is received and what a card in progress holds. */
  @property() left = "0.00";
  /** Whether the bill already holds money received or a card in progress. */
  @property({ type: Boolean }) taken = false;
  /** The table's guest count, or the record's count when there is a record. */
  @property({ attribute: false }) startCount: number | null = null;
  /** The count chosen before the share's Pay was opened; set, it is where the screen starts. */
  @property({ attribute: false }) keptCount: number | null = null;
  /** The guests the record counts as paid, in order. */
  @property({ attribute: false }) paid: readonly PaidShare[] = [];

  /** Guests are splitting on their phones: the count is of those still to pay, wherever others paid. */
  @property({ type: Boolean }) byPhone = false;

  /** The number is being sent; `failed` is why the last one sent was not taken. */
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) failed = "";

  /** The count chosen; the count shown and started is this held inside the limits. */
  @state() private count = 2;

  /** Whether the count is of the guests still to pay, not of all of them. */
  get #asksLeft(): boolean {
    return this.byPhone || (this.taken && this.paid.length === 0);
  }

  get #shown(): number {
    return Math.max(this.#min, Math.min(this.#max, this.count));
  }

  get #min(): number {
    return Math.max(this.byPhone ? 1 : 2, this.paid.length + 1);
  }

  /** The paid guests the number on screen leaves out. */
  get #uncounted(): number {
    return this.byPhone ? this.paid.length : 0;
  }

  get #max(): number {
    return Math.min(MAX_GUEST_COUNT, this.paid.length + this.#cents);
  }

  get #cents(): number {
    return cents(this.left);
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    const paidBefore = changed.get("paid") as readonly PaidShare[] | undefined;
    // A card received changes no count, so the count being chosen stays.
    if (
      changed.has("startCount") ||
      changed.has("keptCount") ||
      changed.has("taken") ||
      changed.has("left") ||
      (changed.has("paid") && paidBefore?.length !== this.paid.length)
    )
      this.count =
        this.keptCount ?? (this.#asksLeft && !this.byPhone ? 2 : (this.startCount ?? this.#min));
  }

  protected override firstUpdated(): void {
    void this.#focusBack();
  }

  async #focusBack(): Promise<void> {
    const bar = this.renderRoot.querySelector<WtTopBar>("wt-top-bar")!;
    await bar.updateComplete;
    const back = bar.shadowRoot!.querySelector<WtButton>("wt-button");
    await back?.updateComplete;
    back?.focus();
  }

  #onCount(event: CustomEvent<{ value: number }>): void {
    event.stopPropagation();
    this.count = event.detail.value + this.#uncounted;
  }

  #start(shares: readonly Decimal[]): void {
    this.dispatchEvent(
      new CustomEvent<SplitEquallyStartDetail>("split-equally-start", {
        detail: { guests: this.#shown, amount: shares[0]! },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #back(): void {
    this.dispatchEvent(new CustomEvent("split-equally-back", { bubbles: true, composed: true }));
  }

  override render() {
    const paid = this.paid.length;
    const count = this.#shown;
    const shares = count > this.#max ? [] : equalShares(decimal(this.left), count - paid);
    const rows = shareRows(this.paid, null, shares);
    const title = t("bill_pay.way_share");
    return html`<wt-full-screen-panel .bodyLabel=${title}>
      <wt-top-bar
        slot="header"
        .heading=${title}
        .subtitle=${fill(t(this.taken ? "split_equally.subtitle_left" : "split_equally.subtitle"), {
          bill: this.billName,
          amount: money(this.left),
        })}
        .backLabel=${t("bill_pay.title")}
        @wt-back=${(event: Event) => {
          event.stopPropagation();
          this.#back();
        }}
      ></wt-top-bar>
      <p class="question" data-split-question>
        ${t(this.#asksLeft ? "split_equally.question_left" : "split_equally.question")}
      </p>
      <div class="count">
        <wt-stepper
          variant="round"
          .disabled=${this.busy}
          .value=${count - this.#uncounted}
          .min=${this.#min - this.#uncounted}
          .max=${this.#max - this.#uncounted}
          .label=${t("seat.guest_count")}
          .decreaseLabel=${(label: string) => fill(t("action.decrease"), { label })}
          .increaseLabel=${(label: string) => fill(t("action.increase"), { label })}
          @wt-change=${(event: CustomEvent<{ value: number }>) => this.#onCount(event)}
        ></wt-stepper>
      </div>
      <wt-share-list .label=${t("split_equally.shares")} .shares=${rows}></wt-share-list>
      <wt-foot-button-bar slot="footer">
        ${formMessage(this.failed, "message")}
        <wt-button
          data-split-start
          variant="primary"
          .disabled=${this.busy || shares.length === 0}
          @click=${() => this.#start(shares)}
          >${fill(t("split_equally.start"), {
            guest: guest(paid + 1),
            amount: money(shares[0] ?? "0.00"),
          })}</wt-button
        >
      </wt-foot-button-bar>
    </wt-full-screen-panel>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-split-equally": TillSplitEqually;
  }
}
