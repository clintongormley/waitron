import { LitElement, css, html } from "lit";
import { customElement } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";

@customElement("wt-foot-button-bar")
export class WtFootButtonBar extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        --wt-foot-link-height: var(--wt-tap-min);
        --wt-foot-action-height: calc(var(--wt-tap-min) + var(--wt-space-2));
        --wt-foot-padding-inline: max(
          var(--wt-space-4),
          calc((100% - var(--wt-foot-content-max-width, 100%)) / 2)
        );
        --wt-foot-action-font-size: var(--wt-font-size-lg);
      }

      footer {
        display: grid;
        gap: var(--wt-space-2);
        padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2) var(--wt-foot-padding-inline);
        padding-block-end: var(--wt-foot-padding-bottom, var(--wt-space-5));
        border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
        background: var(--wt-color-surface);
        /* The shared form line in the message slot: with the gap, 12 px to the actions. A
           wt-form-actions there draws only its line, laid out where it is. */
        --wt-form-message-margin: 0 0 var(--wt-space-1);
        --wt-form-actions-in-place: true;
      }

      .actions {
        display: grid;
        gap: var(--wt-space-2);
      }

      :host([layout="row"]) .actions {
        display: flex;
        flex-wrap: var(--wt-foot-actions-wrap, wrap);
      }

      /* A flex host stretches its inner control to its line's height, set by that line's tallest
         action. This rule outranks the button's own [hidden] rule, so it must skip hidden ones. */
      :host([layout="row"]) .actions > slot::slotted(wt-button:not([hidden])) {
        display: flex;
      }

      ::slotted(wt-button) {
        --wt-tap-min: var(--wt-foot-action-height);
        --wt-action-font-size: var(--wt-foot-action-font-size);
        text-wrap: balance;
      }

      ::slotted([slot="link"]) {
        justify-self: center;
        --wt-tap-min: var(--wt-foot-link-height);
        --wt-action-font-size: var(--wt-font-size-md);
        --wt-action-text: var(--wt-color-primary-text);
      }
    `,
  ];

  override render() {
    return html`<footer part="footer">
      <slot name="message"></slot>
      <div class="actions"><slot></slot></div>
      <slot name="link"></slot>
    </footer>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-foot-button-bar": WtFootButtonBar;
  }
}
