import { LitElement } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import { LocaleChangeController } from "../state/locale-controller.js";
import { orderFootStyles, renderOrderFoot } from "./order-foot.js";

/** Draws the order foot in a shadow root of its own, as the screen does in its own, and reports
 * each tap as an `order-foot-<action>` event on the page. */
@customElement("test-order-foot")
export class TestOrderFoot extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
  }

  static override styles = [baseStyles, orderFootStyles];

  @property({ type: Boolean }) menu = false;
  @property({ attribute: false }) payAmount: string | null = null;
  @property({ type: Boolean }) payAmountPending = false;
  @property({ type: Boolean }) payDisabled = false;
  @property({ attribute: false }) sendCount: number | null = 0;
  @property({ type: Boolean }) sendDisabled = false;
  @property({ type: Boolean }) sendLoading = false;
  @property({ type: Boolean }) busy = false;

  #emit(action: string): void {
    this.dispatchEvent(new CustomEvent(`order-foot-${action}`, { bubbles: true, composed: true }));
  }

  override render() {
    return renderOrderFoot({
      menu: this.menu,
      payAmount: this.payAmount,
      payAmountPending: this.payAmountPending,
      payDisabled: this.payDisabled,
      sendCount: this.sendCount,
      sendDisabled: this.sendDisabled,
      sendLoading: this.sendLoading,
      busy: this.busy,
      onMenu: () => this.#emit("menu"),
      onPay: () => this.#emit("pay"),
      onSend: () => this.#emit("send"),
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "test-order-foot": TestOrderFoot;
  }
}
