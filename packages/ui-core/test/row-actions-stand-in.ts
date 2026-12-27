import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import "../src/components/wt-icon.js";
import { baseStyles } from "../src/base-styles.js";
import { delegatesFocusShadowRootOptions } from "../src/interactive.js";

/** Stands in for `packages/ui`'s menu: a button of its size and a list that opens and closes.
 * `packages/ui`'s `wt-selecting-header.menu.test.ts` checks the bar with the menu itself. */
@customElement("wt-row-actions")
export class RowActionsStandIn extends LitElement {
  static override shadowRootOptions = delegatesFocusShadowRootOptions;
  static override styles = [
    baseStyles,
    css`
      :host {
        display: inline-block;
      }
      button {
        min-width: var(--wt-tap-min);
        min-height: var(--wt-tap-min);
        color: var(--wt-color-text);
        font: inherit;
      }
    `,
  ];

  @property() label = "";
  @property({ type: Boolean }) disabled = false;

  get #openList() {
    return this.renderRoot.querySelector<HTMLElement>(":popover-open");
  }

  constructor() {
    super();
    this.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !this.#openList) return;
      event.preventDefault();
      event.stopPropagation();
      this.hide({ restoreFocus: true });
    });
  }

  hide({ restoreFocus = false } = {}): void {
    this.#openList?.hidePopover();
    if (restoreFocus) this.renderRoot.querySelector("button")!.focus();
  }

  override render() {
    return html`<button
        part="trigger"
        aria-label=${this.label}
        ?disabled=${this.disabled}
        popovertarget="list"
      >
        <slot name="trigger"><wt-icon name="chevron-down"></wt-icon></slot>
      </button>
      <div id="list" popover><slot></slot></div>`;
  }
}
