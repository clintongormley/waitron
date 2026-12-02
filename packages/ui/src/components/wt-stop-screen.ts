import { css } from "lit";
import { customElement, property } from "lit/decorators.js";
import { onModalChange, topModal } from "../modal-layer.js";
import { WtDialog } from "./wt-dialog.js";

@customElement("wt-stop-screen")
export class WtStopScreen extends WtDialog {
  @property({ reflect: true }) tone: "danger" | "neutral" = "danger";

  constructor() {
    super();
    this.dismissible = false;
  }

  #stopWatchingModals?: () => void;

  override connectedCallback(): void {
    super.connectedCallback();
    this.#stopWatchingModals = onModalChange(() => {
      // Raising a stop screen reannounces it, so two stop screens must not raise over each other.
      if (this.open && !(topModal() instanceof WtStopScreen)) this.raiseModal();
    });
  }

  override disconnectedCallback(): void {
    this.#stopWatchingModals?.();
    super.disconnectedCallback();
    if (this.open) this.refocus();
  }

  static override styles = [
    ...WtDialog.styles,
    css`
      dialog {
        inset: 0;
        width: 100%;
        height: 100%;
        max-width: none;
        max-height: none;
        margin: 0;
        border: 0;
        border-radius: 0;
        background: var(--wt-color-danger);
        color: var(--wt-color-on-danger);
      }

      :host([tone="neutral"]) dialog {
        background: var(--wt-color-bg);
        color: var(--wt-color-text);
      }

      .body {
        width: 100%;
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: safe center;
        gap: var(--wt-space-2);
        text-align: center;
      }

      .heading-row {
        margin: 0;
      }

      h2 {
        font-size: var(--wt-font-size-xl);
      }

      .description {
        margin: 0;
        font-size: var(--wt-font-size-lg);
      }

      ::slotted(wt-button) {
        width: 100%;
        max-width: var(--wt-till-form-column-width);
        margin-block-start: var(--wt-space-2);
      }

      :host(:not([tone="neutral"])) ::slotted(wt-button) {
        --wt-action-background: var(--wt-color-on-danger);
        --wt-action-hover: var(--wt-color-on-danger);
        --wt-action-text: var(--wt-color-danger);
        --wt-action-border-color: var(--wt-color-on-danger);
      }

      ::slotted(p) {
        margin: var(--wt-space-2) 0 0;
      }
    `,
  ];
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-stop-screen": WtStopScreen;
  }
}
