import { LitElement, type PropertyValues, css, html } from "lit";
import { customElement, property, query } from "lit/decorators.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import type { WtRowActions } from "@waitron/ui";

/** The shared bottom sheet, opened by the screen rather than by a trigger of its own. Its
 * choices are its children. It reports `wt-close` whenever the sheet goes away, and then hands
 * focus back to what had it at opening, if that is still on the page. */
@customElement("till-draft-move-sheet")
export class TillDraftMoveSheet extends LitElement {
  static override styles = css`
    :host {
      display: contents;
    }
    wt-row-actions::part(trigger) {
      display: none;
    }
  `;

  @property({ type: Boolean, reflect: true }) open = false;
  @property() heading = "";
  @query("wt-row-actions") private sheet!: WtRowActions;
  #opener: HTMLElement | null = null;

  protected override async updated(changed: PropertyValues<this>): Promise<void> {
    if (!changed.has("open")) return;
    if (!this.open) {
      this.sheet.hide();
      return;
    }
    let focused = document.activeElement;
    while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
    this.#opener = focused instanceof HTMLElement ? focused : null;
    await this.sheet.updateComplete;
    // Let the release that opened the sheet finish before its popover can light-dismiss.
    await new Promise(requestAnimationFrame);
    if (this.open) this.sheet.show();
  }

  #toggled(event: CustomEvent<{ open: boolean }>): void {
    event.stopPropagation();
    if (event.detail.open) return;
    const opener = this.#opener;
    this.#opener = null;
    this.open = false;
    if (opener?.isConnected) opener.focus();
    this.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
  }

  override render() {
    return html`<wt-row-actions
      bottom-sheet
      label=${this.heading}
      sheet-heading=${this.heading}
      @wt-row-actions-toggle=${this.#toggled}
      ><slot></slot
    ></wt-row-actions>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-draft-move-sheet": TillDraftMoveSheet;
  }
}
