import { LitElement } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import { orderFootStyles } from "./order-foot.js";
import { renderSelectionFoot } from "./selection-foot.js";

/** Draws the selection foot in a shadow root with the order foot's styles, as the screen does, and
 * reports each tap as a `selection-foot-<action>` event on the page. */
@customElement("test-selection-foot")
export class TestSelectionFoot extends LitElement {
  static override styles = [baseStyles, orderFootStyles];
  @property({ attribute: false }) removeCount = 3;
  @property({ attribute: false }) sendCount = 2;
  @property({ type: Boolean }) removeDisabled = false;
  @property({ type: Boolean }) moveDisabled = false;
  @property({ type: Boolean }) sendDisabled = false;

  #emit(action: string): void {
    this.dispatchEvent(
      new CustomEvent(`selection-foot-${action}`, { bubbles: true, composed: true }),
    );
  }

  override render() {
    return renderSelectionFoot({
      removeCount: this.removeCount,
      sendCount: this.sendCount,
      removeDisabled: this.removeDisabled,
      moveDisabled: this.moveDisabled,
      sendDisabled: this.sendDisabled,
      onRemove: () => this.#emit("remove"),
      onMove: () => this.#emit("move"),
      onSend: () => this.#emit("send"),
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "test-selection-foot": TestSelectionFoot;
  }
}
