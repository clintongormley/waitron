import { html, type TemplateResult } from "lit";
import { EARLY_PRESS_MS } from "./reason-steps.js";
import { AmountFeedback } from "./till-amount-entry.js";
import { amountPay } from "./amount-pay.js";
import { refundAmount } from "./refund-payout.js";
import type { BillPayCharge } from "./bill-pay-charge.js";
import type { TillBillPayDialog } from "./bill-pay-dialog.js";
import type { EntryOptions } from "./bill-pay-entry.js";

export class PayTip {
  step: "use-tip" | undefined;
  #typed: string | null = null;
  #ready = 0;
  #restoreFocus = false;
  readonly #feedback: AmountFeedback;

  constructor(
    private pay: TillBillPayDialog,
    private opts: EntryOptions,
    private charge: BillPayCharge,
  ) {
    this.#feedback = new AmountFeedback(pay);
    pay.addController(this);
  }

  hostUpdate() {
    const { balance, busy, confirmationLocked } = this.pay;
    if (this.step && balance && !balance.tipToUse && !busy && !confirmationLocked) {
      this.step = undefined;
      this.pay.payHistory?.retirePayChild("use-tip", "pay");
    }
  }

  action(blocked: boolean) {
    const { balance } = this.pay;
    if (
      !balance?.tipAvailable ||
      !balance.tipToUse ||
      this.opts.chosenWay() !== "whole" ||
      this.opts.sharePay() ||
      this.opts.amountStep() !== null
    )
      return undefined;
    return {
      available: balance.tipAvailable,
      disabled: blocked || this.pay.delivery.blocked || this.pay.confirmationLocked,
      run: () =>
        this.pay.delivery.proceed(this.charge, () => {
          this.#typed = null;
          this.step = "use-tip";
          this.#ready = performance.now() + EARLY_PRESS_MS;
          this.#feedback.reset();
          this.pay.payHistory?.enterPayChild("use-tip");
          void this.opts.focusButton("wt-top-bar");
        }),
    };
  }

  hostUpdated() {
    if (!this.#restoreFocus) return;
    const selector = "[data-quiet-pay-use-tip]";
    const button = this.pay.renderRoot.querySelector<HTMLElementTagNameMap["wt-button"]>(selector);
    // Pay can still be waiting for the Cash quote when Back restores the buttons.
    if (button?.disabled && !this.pay.shadowRoot?.activeElement) return;
    this.#restoreFocus = false;
    if (button && !button.disabled) void this.opts.focusButton(selector);
  }

  leave() {
    this.step = undefined;
    this.#restoreFocus = true;
    this.pay.requestUpdate();
  }

  screen(feedback: TemplateResult) {
    const limit = this.pay.balance?.tipToUse ?? "0.00";
    const value = this.#typed ?? limit;
    return amountPay(this.pay, this.#feedback, {
      value,
      tipLimit: limit,
      padValue: this.#typed ?? "",
      ownReceipt: null,
      decline: "",
      notices: html``,
      feedback,
      back: () => this.opts.backFromChild("use-tip"),
      type: (text) => {
        this.#typed = text;
        this.pay.requestUpdate();
      },
      receipt: () => {},
      review: () => {
        const amount = refundAmount(value, limit);
        if (amount && performance.now() >= this.#ready && !this.pay.boxOffline)
          this.opts.emit("bill-pay-use-tip", amount);
      },
    });
  }
}
