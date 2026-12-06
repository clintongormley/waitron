import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { t } from "../i18n/t.js";

/** Where a dragged new dish is dropped to remove it; `hot` while the dish is over it. The draft
 * bar's Remove is the way without dragging, so the area is hidden from screen readers. */
@customElement("till-drag-bin")
export class TillDragBin extends LitElement {
  @property({ type: Boolean, reflect: true }) hot = false;
  @property() label?: string;

  static override styles = css`
    :host {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: calc(var(--wt-space-1) * 2.5);
      box-sizing: border-box;
      height: calc(var(--wt-space-6) * 2 + var(--wt-space-2));
      margin: calc(var(--wt-space-1) * 2.5) var(--wt-space-3)
        calc(var(--wt-space-5) - var(--wt-space-1) / 2);
      border: 2px dashed var(--wt-color-danger);
      border-radius: var(--wt-radius-lg);
      background: var(--wt-color-tab-danger-tint);
      color: var(--wt-color-danger);
      font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
      font-weight: var(--wt-font-weight-bold);
    }
    wt-icon {
      inline-size: var(--wt-space-5);
      block-size: var(--wt-space-5);
      --wt-action-native-icon-color: var(--wt-color-danger);
    }
    :host([hot]:not([slot="drag-bin"])) {
      border-style: solid;
      box-shadow: inset 0 0 0 2px var(--wt-color-danger);
    }
  `;

  override connectedCallback(): void {
    super.connectedCallback();
    this.setAttribute("aria-hidden", "true");
  }

  get contentTop(): number | undefined {
    const icon = this.renderRoot.querySelector("wt-icon");
    const label = this.renderRoot.querySelector("span");
    if (icon === null || label === null) return undefined;
    return Math.min(icon.getBoundingClientRect().top, label.getBoundingClientRect().top);
  }

  override render() {
    return html`<wt-icon name="menu-delete"></wt-icon
      ><span>${this.label ?? t("action.remove")}</span>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-drag-bin": TillDragBin;
  }
}
