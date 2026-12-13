import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";

/**
 * The look of a form's one message about a failed submission, for any shadow root that shows it.
 * A link in it that fits on a line moves to the next line whole rather than breaking, at a hyphen
 * or anywhere else; one longer than the line wraps within it.
 */
export const formMessageStyles = css`
  .form-message {
    display: block;
    width: 100%;
    max-width: var(--wt-field-max-width);
    margin: 0 0 var(--wt-space-2);
    color: var(--wt-color-danger);
    font-size: var(--wt-font-size-sm);
    text-align: start;
  }
  .form-message a {
    display: inline-block;
    overflow-wrap: anywhere;
  }
`;

/**
 * A link in that message, for a shadow root with no link colour of its own: kept apart from
 * `formMessageStyles` so a screen that colours its own links keeps its colour.
 */
export const formMessageLinkStyles = css`
  .form-message a {
    color: var(--wt-color-primary-text);
  }
`;

/** A form's one message about a failed submission, on its own line; nothing when it is empty.
 * Its shadow root must include `formMessageStyles`. `slot` names the slot it goes in, if any. */
export function formMessage(message: string | TemplateResult, slot?: string) {
  return message === ""
    ? nothing
    : html`<p class="form-message" role="alert" data-error slot=${slot ?? nothing}>${message}</p>`;
}

/** How an app draws a foot's message instead of the red line. */
export type FootMessageDrawing = (message: string | TemplateResult) => TemplateResult;

let footMessageDrawing: FootMessageDrawing | undefined;

/** Sets how every row and window foot draws its message from their next render; `undefined`
 * restores the red line. */
export function setFootMessageDrawing(drawing: FootMessageDrawing | undefined): void {
  footMessageDrawing = drawing;
}

/** Whether an app has set a drawing for foot messages. */
export function footMessageDrawn(): boolean {
  return footMessageDrawing !== undefined;
}

/**
 * The holder of a drawn foot message, inside a zero-height `.foot-anchor` standing on the foot's
 * line: it floats `--wt-space-2` above that line, `--wt-foot-message-inset` in from each side, and
 * scrolls once taller than `--wt-foot-message-room`, which its container sets along with
 * `data-scrolls`. Its padding leaves room for the box's shadow and, above it, a ✕'s label, which
 * the holder would otherwise clip, until it scrolls; it takes no presses.
 */
export const footMessageStyles = css`
  .foot-anchor {
    position: relative;
    flex: none;
    height: 0;
  }

  .foot-message {
    --bleed-inline: var(--wt-space-5);
    --bleed-start: var(--wt-space-6);
    --bleed-end: var(--wt-space-6);
    --wt-foot-message-room: 100dvh;
    position: absolute;
    inset-inline: calc(var(--wt-foot-message-inset, 0px) - var(--bleed-inline));
    bottom: calc(var(--wt-space-2) - var(--bleed-end));
    z-index: 2;
    max-height: calc(var(--wt-foot-message-room) + var(--bleed-start) + var(--bleed-end));
    padding: var(--bleed-start) var(--bleed-inline) var(--bleed-end);
    overflow-y: auto;
    overscroll-behavior: contain;
    pointer-events: none;
  }

  .foot-message > * {
    pointer-events: auto;
  }

  /* Scrolled content shows in a scroller's padding, where it would cover the foot. */
  .foot-message[data-scrolls] {
    --bleed-start: 0px;
    --bleed-end: 0px;
  }
`;

/** A foot's message as the app draws it, floating above the foot's line in a `.foot-anchor`, or
 * today's red line where no app has set a drawing. Its shadow root must include
 * `formMessageStyles` and `footMessageStyles`. */
export function footMessage(message: string | TemplateResult) {
  if (message === "" || !footMessageDrawing) return formMessage(message);
  return html`<div class="foot-anchor">
    <div class="foot-message" data-error data-foot-message>${footMessageDrawing(message)}</div>
  </div>`;
}

export type FormErrorEvent = CustomEvent<{ message: string | TemplateResult }>;

/** `node`'s parent in the tree the browser lays out: a slotted element's slot, a shadow root's host. */
function flatParent(node: Node): Node | null {
  if (node instanceof Element && node.assignedSlot) return node.assignedSlot;
  return node instanceof ShadowRoot ? node.host : node.parentNode;
}

/** Whether `element` scrolls the content that overflows it, rather than showing or clipping it. */
function scrollsOverflow(element: Element): boolean {
  const overflow = getComputedStyle(element).overflowY;
  return overflow !== "visible" && overflow !== "clip";
}

@customElement("wt-form-actions")
export class WtFormActions extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    formMessageLinkStyles,
    footMessageStyles,
    css`
      :host {
        display: block;
        width: 100%;
        position: sticky;
        bottom: 0;
        z-index: 1;
        padding-bottom: var(--wt-space-2);
        background: var(--wt-form-actions-surface, var(--wt-color-surface));
        container-type: scroll-state;
      }

      :host([data-actions-empty]) {
        display: none;
      }

      /* Holding only a drawn message, the row takes no room and the message floats above it. */
      :host([data-actions-empty][data-foot-message]) {
        display: block;
        padding-bottom: 0;
      }

      :host([data-actions-empty][data-foot-message]) :is(.bar, .below) {
        display: none;
      }

      /* For the one call of the row's own scrollIntoView. Important, so a screen's own position
         for the row does not hold it during that call. */
      :host([data-actions-placing]) {
        position: static !important;
      }

      /* On the wrapper rather than the host, so the line drawn while held is the row's top edge.
         The border is always there, unpainted until held, so being held keeps the row's height. */
      .bar {
        padding-top: var(--wt-space-2);
        border-top: 1px solid transparent;
      }

      /* The scroller's bottom padding, which a held row stops above and content would show
         through. Its height is measured from the scroller. */
      .below {
        display: none;
        position: absolute;
        inset-inline: 0;
        top: 100%;
        background: var(--wt-form-actions-surface, var(--wt-color-surface));
      }

      @container scroll-state(stuck: bottom) {
        .bar {
          border-top-color: var(--wt-color-border);
        }

        .below {
          display: block;
        }

        /* In the row's own box for that call, so the scroll also brings in the padding a held row
           stops above, and the row lands where it is held. */
        :host([data-actions-placing]) .below {
          position: static;
        }
      }

      /* Where scroll-state queries are missing (WebKit 27.2), the same held look from
         scroll-driven animations. A view timeline follows the element's place as if the row were
         not held, and each inset puts the view's start edge where that place ends once the row
         rests at the view's foot: for the bar, the host's and the scroller's bottom padding above
         the view's end; for the strip, the view's end. */
      @supports (animation-timeline: view()) and (not (container-type: scroll-state)) {
        .bar {
          animation: wt-form-actions-held-line step-end backwards;
          animation-timeline: view(block calc(100% - var(--below, 0px) - var(--wt-space-2)) 0px);
        }

        /* With display: none the view timeline has nothing to follow, so here the strip stays laid
           out, hidden until held. */
        .below {
          display: block;
          visibility: hidden;
          animation: wt-form-actions-held-below step-end backwards;
          animation-timeline: view(block 100% 0px);
        }

        :host([data-actions-placing]) .below {
          position: static;
        }
      }

      @keyframes wt-form-actions-held-line {
        from {
          border-top-color: var(--wt-color-border);
        }
      }

      @keyframes wt-form-actions-held-below {
        from {
          visibility: visible;
        }
      }

      /* Set by a container that keeps the row in view itself (wt-dialog's footer), or that places
         it on a line with other content rather than below a form. */
      @container style(--wt-form-actions-in-place: true) {
        :host {
          position: static;
          padding-bottom: 0;
          background: none;
        }

        .bar {
          padding-top: 0;
          border-top: 0;
        }

        .below {
          display: none;
        }
      }

      /* The same for a row directly in a dialog's footer, also in browsers without style queries. */
      :host([slot="footer"]) {
        position: static;
        padding-bottom: 0;
        background: none;
      }

      :host([slot="footer"]) .bar {
        padding-top: 0;
        border-top: 0;
      }

      :host([slot="footer"]) .below {
        display: none;
      }

      .actions {
        display: flex;
        align-items: center;
        width: 100%;
        gap: var(--wt-space-2);
      }

      .cancel {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-2);
        align-self: flex-end;
      }

      /* Growing into the room Cancel leaves, so a button here can push itself to the left with an
         auto margin. */
      .primary {
        display: flex;
        flex: 1 1 auto;
        flex-wrap: wrap;
        align-items: center;
        justify-content: flex-end;
        margin-inline-start: auto;
        gap: var(--wt-space-2);
      }

      /* The groups step aside, so an empty one takes no row and no gap. */
      :host([stacked]) .actions {
        flex-direction: column;
        align-items: stretch;
      }

      :host([stacked]) .cancel,
      :host([stacked]) .primary {
        display: contents;
      }

      ::slotted(wt-button:not([variant="link"])) {
        --wt-tap-min: var(--wt-form-actions-button-height, inherit);
        --wt-action-font-size: var(--wt-form-actions-button-font-size, inherit);
      }
    `,
  ];

  /** The form's one message about a failed submission, shown above the actions. */
  @property() error: string | TemplateResult = "";

  /** One action a row, each the row's full width, in the order they sit side by side: for a narrow
   * screen where a pair would wrap their words. */
  @property({ type: Boolean, reflect: true }) stacked = false;

  /** Off while a container shows `error` instead — `wt-dialog` does, above its footer's content. */
  @property({ attribute: false }) showError = true;

  /** The message is the red line even where an app has set a drawing for foot messages. */
  @property({ type: Boolean, attribute: "message-as-line" }) messageAsLine = false;

  get #drawn(): boolean {
    return this.showError && footMessageDrawn() && !this.messageAsLine;
  }

  private watched!: Node;
  #focusFrame = 0;
  readonly #resize = new ResizeObserver(() => this.#fitBelow());
  /** The scroller `#fitBelow` measured, observed as well: its padding can change while the row's
   * size does not. Only its content box is observed, so this follows a scroller sized border-box,
   * as `baseStyles` sizes everything in a shadow root. */
  #measured: Element | null = null;
  #measureFrame = 0;

  override connectedCallback(): void {
    super.connectedCallback();
    this.watched = this.parentNode!;
    this.watched.addEventListener("focusin", this.onFocusIn);
    this.#resize.observe(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.watched.removeEventListener("focusin", this.onFocusIn);
    this.#resize.unobserve(this);
    cancelAnimationFrame(this.#measureFrame);
    this.#measure(null);
    cancelAnimationFrame(this.#focusFrame);
    this.#focusFrame = 0;
  }

  /** Keeps a field that focus reaches under the held row in view above it (WCAG 2.4.11). A frame
   * later, so the browser's own scroll to the field has happened. */
  private readonly onFocusIn = (event: Event): void => {
    cancelAnimationFrame(this.#focusFrame);
    const path = event.composedPath();
    const field = path[0];
    if (!(field instanceof HTMLElement) || path.includes(this)) return;
    const holders = new Set<Node>();
    for (let at = flatParent(this); at; at = flatParent(at)) holders.add(at);
    if (holders.has(field)) return;
    // A modal dialog or an open popover the row is not in is drawn over it, so is not under it.
    const over = (at: EventTarget) =>
      at instanceof Element && !holders.has(at) && at.matches(":modal, :popover-open");
    if (path.some(over)) return;
    this.#focusFrame = requestAnimationFrame(() => {
      this.#focusFrame = 0;
      if (getComputedStyle(this).position !== "sticky") return;
      const row = this.getBoundingClientRect();
      const below = this.renderRoot.querySelector(".below")!;
      const covered = below.checkVisibility({ visibilityProperty: true })
        ? below.getBoundingClientRect().bottom
        : row.bottom;
      const box = field.getBoundingClientRect();
      if (box.bottom <= row.top || box.top >= covered) return;
      if (box.right <= row.left || box.left >= row.right) return;
      this.scroller().scrollBy({ top: box.bottom - row.top });
    });
  };

  /** A held row is always on screen, so the browser would not scroll the scroller that holds it.
   * This scrolls to where the row rests at the form's end instead; with `block: "nearest"` or
   * `"end"`, what is said just above the row comes into view above it. */
  override scrollIntoView(arg?: boolean | ScrollIntoViewOptions): void {
    this.toggleAttribute("data-actions-placing", true);
    try {
      super.scrollIntoView(arg);
    } finally {
      this.removeAttribute("data-actions-placing");
    }
  }

  /** What scrolls under the row: the nearest ancestor that can scroll, else the page. */
  private scroller(): Element {
    for (let at = flatParent(this); at; at = flatParent(at)) {
      if (!(at instanceof Element) || at.scrollHeight <= at.clientHeight) continue;
      if (scrollsOverflow(at)) return at;
    }
    return document.documentElement;
  }

  /** Sizes the strip below the row to the bottom padding of the scroller that holds it. The page
   * holds it with none. */
  #fitBelow(): void {
    let scroller: Element | null = null;
    for (let at = flatParent(this); at && at !== document.body; at = flatParent(at)) {
      if (at instanceof Element && scrollsOverflow(at)) {
        scroller = at;
        break;
      }
    }
    const padding = scroller ? getComputedStyle(scroller).paddingBottom : "0px";
    this.renderRoot.querySelector<HTMLElement>(".below")!.style.height = padding;
    this.renderRoot.querySelector<HTMLElement>(".bar")!.style.setProperty("--below", padding);
    cancelAnimationFrame(this.#measureFrame);
    // A frame later: observing the scroller, which sits above the row, from this observer's own
    // callback leaves its first report undelivered, and the browser reports that as an error.
    if (scroller !== this.#measured)
      this.#measureFrame = requestAnimationFrame(() => this.#measure(scroller));
  }

  #measure(scroller: Element | null): void {
    if (scroller === this.#measured) return;
    if (this.#measured) this.#resize.unobserve(this.#measured);
    if (scroller) this.#resize.observe(scroller);
    this.#measured = scroller;
  }

  /** With no slotted element and no red line, the row takes no room and covers nothing. */
  private syncEmpty(): void {
    const said = this.showError && this.error !== "";
    const drawn = said && this.#drawn;
    const filled =
      (said && !drawn) ||
      [...this.renderRoot.querySelectorAll("slot")].some(
        (slot) => slot.assignedElements({ flatten: true }).length > 0,
      );
    this.toggleAttribute("data-actions-empty", !filled);
    this.toggleAttribute("data-foot-message", drawn);
  }

  override updated(changed: Map<string, unknown>): void {
    this.syncEmpty();
    if (!changed.has("error")) return;
    this.dispatchEvent(
      new CustomEvent("wt-form-error", {
        detail: { message: this.error },
        bubbles: true,
        composed: true,
      }),
    );
  }

  override render() {
    const drawn = this.#drawn;
    return html`
      ${drawn ? footMessage(this.error) : nothing}
      <div class="bar" data-bar>
        <slot name="above" @slotchange=${this.syncEmpty}></slot>
        ${this.showError && !drawn ? formMessage(this.error) : nothing}
        <div class="actions" data-actions>
          <div class="cancel">
            <slot name="start" @slotchange=${this.syncEmpty}></slot>
            <slot name="cancel" @slotchange=${this.syncEmpty}></slot>
          </div>
          <div class="primary">
            <slot name="secondary" @slotchange=${this.syncEmpty}></slot
            ><slot @slotchange=${this.syncEmpty}></slot>
          </div>
        </div>
      </div>
      <div class="below"></div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-form-actions": WtFormActions;
  }
  interface HTMLElementEventMap {
    "wt-form-error": FormErrorEvent;
  }
}
