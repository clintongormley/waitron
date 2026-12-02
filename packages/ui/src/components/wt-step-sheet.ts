import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, query } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";
import { drawnElements, isTabbable, tabbables } from "../tabbable.js";
import "./wt-icon.js";
import {
  type MenuPanelPlace,
  menuPanelBeside,
  menuPanelWide,
  placeMenuPanel,
  rememberMenuPanel,
} from "./menu-panel-placement.js";
import {
  menuSheetBackIconStyles,
  menuSheetBackStyles,
  menuSheetForcedEdgeStyles,
  menuSheetGroupStyles,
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
      :host([data-sheet-panel]) [popover]:is(:popover-open, .\\:popover-open) {
        place-items: center;
      }
      /* The menu it continues still dims the page. */
      :host([data-over-menu]) [popover] {
        background: transparent;
      }
      .sheet {
        display: flex;
        flex-direction: column;
        ${sheetSurfaceStyles}
        ${menuSheetSurfaceStyles}
        background: var(--wt-color-menu-sheet-ground);
      }
      .sheet:focus {
        outline: none;
      }
      .sheet::before {
        ${menuSheetHandleStyles}
      }
      /* As a wide menu sheet's panel, so a step opened from one keeps its place and size. */
      :host([data-sheet-panel]) .sheet {
        inline-size: var(--wt-menu-sheet-panel-width);
        max-inline-size: 100%;
        max-height: calc(
          100dvh - var(--wt-keyboard-top) - var(--bottom-sheet-inset) - var(
              --wt-row-actions-bottom
            ) -
            2 * var(--wt-space-2)
        );
        padding-block-start: var(--wt-space-4);
        border-radius: var(--wt-radius-lg);
        box-shadow: var(--wt-shadow-2);
      }
      :host([data-sheet-panel]) .sheet::before {
        display: none;
      }
      /* Until it is placed with its rows in, the panel is drawn but not seen. */
      :host([data-placing]) .sheet {
        opacity: 0;
      }
      h2 {
        ${menuSheetHeadingStyles}
        padding-inline: calc(var(--wt-space-3) + var(--wt-menu-row-padding-start));
      }
      .back {
        ${menuSheetBackStyles}
      }
      .back wt-icon {
        ${menuSheetBackIconStyles}
      }
      .back:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      .message {
        margin: 0;
        padding: var(--wt-space-1) calc(var(--wt-space-3) + var(--wt-menu-row-padding-start))
          var(--wt-space-2);
        color: var(--wt-color-text);
        font-size: var(--wt-font-size-md);
      }
      .rows {
        ${menuSheetRowsStyles}
        padding-inline: var(--wt-space-3);
      }
      ::slotted([data-sheet-group]) {
        ${menuSheetGroupStyles}
      }
      ::slotted([data-sheet-group]:not(:last-child)) {
        margin-block-end: var(--wt-space-2);
      }
      @media (forced-colors: active) {
        .sheet {
          ${menuSheetForcedEdgeStyles}
        }
        :host([data-sheet-panel]) .sheet {
          border: var(--wt-field-line-width) solid CanvasText;
        }
      }
      @media (prefers-reduced-motion: no-preference) {
        :host(:not([data-sheet-panel])) [popover]:is(:popover-open, .\\:popover-open) .sheet {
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
  /** The control whose menu sheet this step continues. Above the menu panel breakpoint the step is
   * then drawn as that menu's panel, beside it or centred if it is not drawn, placed when the step
   * opens and when the window resizes; without one the step rises from the bottom at every width.
   * The anchor's menu, if still open as the step opens, closes once the step is seen. */
  @property({ attribute: false }) anchor: Element | null = null;
  /** The anchor's edge the wide panel lines up with, as that menu's `align`. */
  @property() align: "start" | "end" = "start";

  @query("[popover]") private layer!: HTMLElement;
  @query(".sheet") private sheet!: HTMLElement;
  @query(".rows") private rows!: HTMLElement;
  #opener: HTMLElement | null = null;
  #focusing: Promise<void> = Promise.resolve();
  // The panel's place, which rows arriving later continue from.
  #panelPlace?: MenuPanelPlace;
  // The anchor's menu panel's place as this step opens, which its first place continues from.
  #carried?: MenuPanelPlace;
  // The anchor's menu, open as this step opened, which shows until the step is seen.
  #menu: HTMLElement | null = null;
  // Rows added after opening can outgrow the panel's side. Placing it from this callback would
  // resize the observed sheet inside it, which the browser reports as a loop.
  readonly #sheetResize = new ResizeObserver(() =>
    requestAnimationFrame(() => {
      if (this.#isShown() && this.hasAttribute("data-sheet-panel")) this.#place();
    }),
  );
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
    this.#sheetResize.disconnect();
    window.removeEventListener("resize", this.#place);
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
    this.#menu =
      this.anchor?.shadowRoot?.querySelector<HTMLElement>("[popover]:popover-open") ?? null;
    this.toggleAttribute("data-over-menu", this.#menu !== null);
    this.layer.showPopover();
    this.#panelPlace = undefined;
    this.#carried = this.anchor === null ? undefined : menuPanelBeside(this.anchor, this, false);
    this.#place();
    // A page adds rows as the step opens; they are all drawn by the next frame.
    if (this.hasAttribute("data-sheet-panel")) {
      this.toggleAttribute("data-placing", true);
      requestAnimationFrame(() => this.#settle());
    } else this.#takeOver();
    this.#sheetResize.observe(this.sheet);
    window.addEventListener("resize", this.#place);
    this.#focusStart();
  }

  #settle(): void {
    if (!this.hasAttribute("data-placing")) return;
    this.#panelPlace = undefined;
    if (this.#isShown()) this.#place();
    this.#carried = undefined;
    this.removeAttribute("data-placing");
    this.#takeOver();
  }

  /** Closes the anchor's menu in the frame this step is first seen, so no frame shows neither. */
  #takeOver(): void {
    if (this.#menu?.matches(":popover-open") && this.#isShown()) this.#menu.hidePopover();
    this.#menu = null;
    this.removeAttribute("data-over-menu");
  }

  readonly #place = (): void => {
    const panel = this.anchor !== null && menuPanelWide(this.layer);
    this.toggleAttribute("data-sheet-panel", panel);
    if (!panel) {
      this.#panelPlace = undefined;
      this.sheet.removeAttribute("style");
      return;
    }
    const from = this.#panelPlace ?? this.#carried;
    const anchor = this.anchor!;
    this.#panelPlace = placeMenuPanel(
      this.layer,
      this.sheet,
      anchor,
      this.align,
      () =>
        this.sheet.getBoundingClientRect().height + this.rows.scrollHeight - this.rows.clientHeight,
      from && { place: from, same: from === this.#panelPlace },
    );
    if (this.#panelPlace) rememberMenuPanel(anchor, this, this.#panelPlace, () => this.#isShown());
  };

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
    this.removeAttribute("data-placing");
    this.removeAttribute("data-over-menu");
    this.#menu = null;
    window.removeEventListener("resize", this.#place);
    this.#sheetResize.disconnect();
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
