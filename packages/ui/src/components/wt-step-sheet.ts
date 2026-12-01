import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, query } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";
import { drawnElements, isTabbable, tabbables } from "../tabbable.js";
import "./wt-icon.js";
import {
  menuSheetForcedEdgeStyles,
  menuSheetHandleStyles,
  menuSheetHeadingStyles,
  menuSheetLayerStyles,
  menuSheetRowsStyles,
  menuSheetSurfaceStyles,
  sheetEnterStyles,
  sheetLayerOpenStyles,
  sheetLayerStyles,
  sheetSurfaceStyles,
} from "./menu-sheet-styles.js";

export type WtStepSheetDismissReason = "escape" | "backdrop";

/** A bottom sheet its page opens and closes through `open`; Escape and a tap on the dimmed page
 * only ask, through `wt-step-sheet-dismiss`: unlike `wt-close`, it reports nothing closed, so a
 * handler for an enclosing dialog's `wt-close` never takes it for its own. */
@customElement("wt-step-sheet")
export class WtStepSheet extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: contents;
      }
      [popover] {
        position: fixed;
        margin: 0;
        color: var(--wt-color-text);
        text-align: start;
        ${sheetLayerStyles}
        ${menuSheetLayerStyles}
      }
      [popover]:is(:popover-open, .\\:popover-open) {
        ${sheetLayerOpenStyles}
      }
      .sheet {
        display: flex;
        flex-direction: column;
        ${sheetSurfaceStyles}
        ${menuSheetSurfaceStyles}
      }
      .sheet:focus {
        outline: none;
      }
      .sheet::before {
        ${menuSheetHandleStyles}
      }
      h2 {
        ${menuSheetHeadingStyles}
      }
      .back {
        display: flex;
        align-items: center;
        align-self: start;
        gap: calc(var(--wt-space-1) * 1.5);
        min-height: var(--wt-tap-min);
        margin: 0;
        padding: var(--wt-space-2) calc(var(--wt-space-3) + var(--wt-space-1) / 2) 0;
        border: 0;
        background: transparent;
        color: var(--wt-color-primary-text);
        font: inherit;
        font-size: calc((3 * var(--wt-font-size-md) + var(--wt-font-size-lg)) / 4);
        font-weight: var(--wt-font-weight-bold);
        text-align: start;
        cursor: pointer;
      }
      .back wt-icon {
        /* The chevron's stroke ends at 11.6 of its 16-unit box; the gap starts there. */
        margin-inline-end: calc(var(--wt-font-size-sm) * (11.6 / 16 - 1));
        color: inherit;
      }
      .back:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      .message {
        margin: 0;
        padding: var(--wt-space-1) var(--wt-menu-row-padding-start) var(--wt-space-2);
        color: var(--wt-color-text);
        font-size: var(--wt-font-size-md);
      }
      .rows {
        ${menuSheetRowsStyles}
      }
      @media (forced-colors: active) {
        .sheet {
          ${menuSheetForcedEdgeStyles}
        }
      }
      @media (prefers-reduced-motion: no-preference) {
        [popover]:is(:popover-open, .\\:popover-open) .sheet {
          ${sheetEnterStyles}
        }
      }
    `,
  ];

  @property({ type: Boolean, reflect: true }) open = false;
  @property() heading = "";
  /** What the step is about, drawn after a chevron on the Back button; no Back without it. */
  @property({ attribute: "back-label" }) backLabel = "";
  /** While set, no row takes a tap or a key. */
  @property({ type: Boolean, reflect: true }) busy = false;
  @property() message = "";

  @query("[popover]") private layer!: HTMLElement;
  @query(".sheet") private sheet!: HTMLElement;
  @query(".rows") private rows!: HTMLElement;
  #opener: HTMLElement | null = null;
  #focusing: Promise<void> = Promise.resolve();
  // A step replaces its rows while `open` stays true; the removed row took focus with it.
  readonly #rowsWatch = new MutationObserver(() => {
    if (this.#isShown() && !this.#holdsFocus()) this.#focusStart(true);
  });

  override connectedCallback(): void {
    super.connectedCallback();
    this.#rowsWatch.observe(this, { childList: true, subtree: true });
    // A popover taken off the page closes; put back, it opens again.
    if (this.hasUpdated && this.open) void this.updateComplete.then(() => this.#show());
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#rowsWatch.disconnect();
  }

  protected override async getUpdateComplete(): Promise<boolean> {
    const result = await super.getUpdateComplete();
    await this.#focusing;
    return result;
  }

  override updated(changed: PropertyValues<this>): void {
    if (!changed.has("open")) return;
    if (this.open) this.#show();
    else if (changed.get("open") === true) this.#hide();
  }

  #isShown(): boolean {
    return this.hasUpdated && this.isConnected && this.open && this.layer.matches(":popover-open");
  }

  #holdsFocus(): boolean {
    return this.matches(":focus-within") || this.sheet.matches(":focus-within");
  }

  #show(): void {
    if (!this.isConnected || this.layer.matches(":popover-open")) return;
    this.#opener = deepActiveElement();
    this.layer.showPopover();
    this.#focusStart();
  }

  /** Focuses the first enabled row control, else Back, else the sheet, once the slotted elements
   * have drawn: a row not yet drawn holds no control to find. With `unlessInside`, focus that has
   * come back inside the sheet meanwhile stays where it is. */
  #focusStart(unlessInside = false): void {
    const focusing = (this.#focusing = drawn(slottedElements(this.rows)).then(() => {
      if (focusing !== this.#focusing || !this.#isShown()) return;
      if (unlessInside && this.#holdsFocus()) return;
      const first = [...tabbables(this.rows, undefined, true)].find(
        (control) => control.getAttribute("aria-disabled") !== "true",
      );
      (first ?? this.renderRoot.querySelector<HTMLElement>(".back") ?? this.sheet).focus();
    }));
  }

  #hide(): void {
    const focusInside = this.#holdsFocus();
    if (this.layer.matches(":popover-open")) this.layer.hidePopover();
    if (focusInside && this.#opener?.isConnected) this.#opener.focus();
    this.#opener = null;
  }

  #dismiss(reason: WtStepSheetDismissReason): void {
    this.dispatchEvent(
      new CustomEvent("wt-step-sheet-dismiss", {
        detail: { reason },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private onLayerClick(event: MouseEvent): void {
    if (event.target !== this.layer) return;
    event.stopPropagation();
    this.#dismiss("backdrop");
  }

  private onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.key === "Tab") {
      this.#wrapTab(event);
      return;
    }
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    this.#dismiss("escape");
  }

  /** The dimmed page stays focusable behind a manual popover, so Tab with no Tab stop after the
   * focused element comes back to the first, and Shift+Tab with none before it goes to the last.
   * The focused element need not be a Tab stop itself: a stepper focuses its group box. */
  #wrapTab(event: KeyboardEvent): void {
    const from = event.composedPath()[0];
    const order = [...drawnElements(this.sheet, undefined, true)];
    const at = from === this.sheet ? -1 : order.indexOf(from as Element);
    if (at === -1 && from !== this.sheet) return;
    const ahead = event.shiftKey ? order.slice(0, at === -1 ? 0 : at) : order.slice(at + 1);
    if (ahead.some(isTabbable)) return;
    event.preventDefault();
    const controls = order.filter(isTabbable);
    (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
  }

  private onBack(event: MouseEvent): void {
    event.stopPropagation();
    this.dispatchEvent(
      new CustomEvent("wt-step-sheet-back", { detail: {}, bubbles: true, composed: true }),
    );
  }

  // While capturing, so a busy sheet's row never sees the click, from a tap or from a key.
  private readonly holdWhileBusy = {
    capture: true,
    handleEvent: (event: Event) => {
      if (!this.busy) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
  };

  override render() {
    return html`
      <div part="layer" popover="manual" @click=${this.onLayerClick} @keydown=${this.onKeydown}>
        <div
          class="sheet"
          part="sheet"
          role="dialog"
          tabindex="-1"
          aria-labelledby=${this.heading ? "heading" : nothing}
          aria-busy=${this.busy ? "true" : nothing}
        >
          ${
            this.backLabel
              ? html`<button type="button" class="back" part="back" @click=${this.onBack}>
                  <wt-icon name="chevron-left" size="sm" aria-hidden="true"></wt-icon
                  ><span>${this.backLabel}</span>
                </button>`
              : nothing
          }
          ${this.heading ? html`<h2 id="heading">${this.heading}</h2>` : nothing}
          ${
            this.message
              ? html`<p class="message" part="message" role="alert">${this.message}</p>`
              : nothing
          }
          <div class="rows" part="rows" @click=${this.holdWhileBusy}><slot></slot></div>
        </div>
      </div>
    `;
  }
}

function slottedElements(rows: HTMLElement): Element[] {
  return rows.querySelector("slot")!.assignedElements({ flatten: true });
}

/** Resolves once every element in `elements`, inside them and inside their shadow roots that
 * reports an `updateComplete` has finished its pending render. */
async function drawn(elements: Element[]): Promise<void> {
  const all = elements.flatMap((element) => [element, ...element.querySelectorAll("*")]);
  const updating = all.filter(
    (element): element is Element & { updateComplete: Promise<unknown> } =>
      "updateComplete" in element,
  );
  if (updating.length === 0) return;
  await Promise.allSettled(updating.map((element) => element.updateComplete));
  await drawn(
    updating.flatMap((element) => (element.shadowRoot ? [...element.shadowRoot.children] : [])),
  );
}

function deepActiveElement(): HTMLElement | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active instanceof HTMLElement ? active : null;
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-step-sheet": WtStepSheet;
  }
}
