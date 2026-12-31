import { LitElement, css, html, nothing, unsafeCSS, type TemplateResult } from "lit";
import "./wt-icon.js";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";
import { dangerIcon } from "../danger-icon.js";
import { FORM_MESSAGE_STYLE } from "../form-message-style.js";

/** The line's look for a shadow root that shows it; see `FORM_MESSAGE_STYLE`. */
export const formMessageStyles = unsafeCSS(FORM_MESSAGE_STYLE);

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
  // prettier-ignore
  return message === ""
    ? nothing
    : html`<p class="form-message" role="alert" data-error slot=${slot ?? nothing}>${dangerIcon("warning")}<span>${message}</span></p>`;
}

/** A form's message about a failed submission: one line, or several things refused, each its own
 * line and sign. An empty one draws nothing. */
export type FormError = string | TemplateResult | readonly (string | TemplateResult)[];

/** Each line of `error` with something to say. */
export const errorLines = (error: FormError): (string | TemplateResult)[] =>
  (Array.isArray(error) ? error : [error]).filter((line) => line !== "");

/** Whether `error` draws other lines than `previous`, comparing each line with `===`; with no
 * `previous`, always. */
export function formErrorChanged(error: FormError, previous: FormError | undefined): boolean {
  if (previous === undefined) return true;
  const now = errorLines(error);
  const before = errorLines(previous);
  return now.length !== before.length || now.some((line, at) => line !== before[at]);
}

export type FormErrorEvent = CustomEvent<{ message: FormError }>;

/** `node`'s parent in the tree the browser lays out: a slotted element's slot, a shadow root's host. */
function flatParent(node: Node): Node | null {
  if (node instanceof Element && node.assignedSlot) return node.assignedSlot;
  return node instanceof ShadowRoot ? node.host : node.parentNode;
}

/** Whether an element styled so scrolls the content that overflows it, rather than showing or
 * clipping it. */
function scrollsOverflow(style: CSSStyleDeclaration): boolean {
  const overflow = style.overflowY;
  return overflow !== "visible" && overflow !== "clip";
}

@customElement("wt-form-actions")
export class WtFormActions extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    formMessageLinkStyles,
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

      /* With the line, the bar's top padding and border step aside, so the line's own space above
         it and the screen's space above the row meet as one margin (in block layout) rather than
         adding up. The held row draws them above the line instead, in the bar's held colours. */
      .bar:has(> .form-message) {
        position: relative;
        padding-top: 0;
        border-top-width: 0;
      }

      /* Where the row's container spaces its items with a gap, margins do not meet, so the line
         takes only what the gap and the row's own margin leave of its 16 px. */
      .bar > .form-message {
        margin: var(
          --wt-form-message-margin,
          max(0px, var(--wt-space-4) - var(--space-above, 0px)) 0 var(--wt-space-3)
        );
      }

      /* Whatever --wt-form-message-margin says, lines in a list stand 12 px apart. */
      .bar > .form-message:has(+ .form-message) {
        margin-block-end: 0;
      }

      .bar > .form-message + .form-message {
        margin-block-start: var(--wt-space-3);
      }

      .bar:has(> .form-message)::before {
        content: "";
        position: absolute;
        inset-inline: 0;
        bottom: 100%;
        height: calc(var(--wt-space-2) + 1px);
        border-top: 1px solid;
        border-top-color: inherit;
        background-color: inherit;
        pointer-events: none;
      }

      @container scroll-state(stuck: bottom) {
        .bar {
          border-top-color: var(--wt-color-border);
          background-color: var(--wt-form-actions-surface, var(--wt-color-surface));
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
          background-color: var(--wt-form-actions-surface, var(--wt-color-surface));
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

        .bar:has(> .form-message)::before,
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

      :host([slot="footer"]) .bar::before,
      :host([slot="footer"]) .below {
        display: none;
      }

      .jump {
        display: flex;
        align-items: center;
        gap: var(--wt-space-1);
        min-height: var(--wt-tap-min);
        background: transparent;
        border: none;
        padding: 0;
        font: inherit;
        text-align: start;
        color: var(--wt-color-text-muted);
        cursor: pointer;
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
        align-self: flex-end;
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

  /** The form's message about a failed submission, shown above the actions. */
  @property({ hasChanged: formErrorChanged }) error: FormError = "";

  /** One action a row, each the row's full width, in the order they sit side by side: for a narrow
   * screen where a pair would wrap their words. */
  @property({ type: Boolean, reflect: true }) stacked = false;

  /** Off while a container shows `error` instead — `wt-dialog` does, above its footer's content. */
  @property({ attribute: false }) showError = true;

  private watched!: Node;
  #focusFrame = 0;
  readonly #resize = new ResizeObserver(() => {
    const { layout, scroller } = this.#holders(true);
    this.#fitBelow(scroller);
    cancelAnimationFrame(this.#fitFrame);
    this.#fitFrame = 0;
    if (scroller === this.#measured && !this.#line) return;
    // A frame later: observing the scroller, which sits above the row, or moving the line, from
    // this observer's own callback leaves a report undelivered, and the browser reports that as
    // an error.
    this.#fitFrame = requestAnimationFrame(() => {
      this.#fitFrame = 0;
      this.#measure(scroller);
      this.#fitSpaceAbove(layout);
    });
  });
  #fitFrame = 0;
  /** The scroller `#fitBelow` measured, observed as well: its padding can change while the row's
   * size does not. Only its content box is observed, so this follows a scroller sized border-box,
   * as `baseStyles` sizes everything in a shadow root. */
  #measured: Element | null = null;

  override connectedCallback(): void {
    super.connectedCallback();
    this.watched = this.parentNode!;
    this.watched.addEventListener("focusin", this.onFocusIn);
    this.#resize.observe(this);
    if (this.hasUpdated) this.#watchTargets();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.watched.removeEventListener("focusin", this.onFocusIn);
    this.#resize.unobserve(this);
    this.#targets?.disconnect();
    cancelAnimationFrame(this.#fitFrame);
    this.#fitFrame = 0;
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
      const bar = this.renderRoot.querySelector(".bar")!;
      // The line and space a held row with its message draws above itself, when painted.
      const band =
        bar.querySelector(":scope > .form-message") &&
        getComputedStyle(bar).borderTopColor !== "rgba(0, 0, 0, 0)"
          ? parseFloat(getComputedStyle(bar, "::before").height)
          : 0;
      const top = row.top - band;
      const below = this.renderRoot.querySelector(".below")!;
      const covered = below.checkVisibility({ visibilityProperty: true })
        ? below.getBoundingClientRect().bottom
        : row.bottom;
      const box = field.getBoundingClientRect();
      if (box.bottom <= top || box.top >= covered) return;
      if (box.right <= row.left || box.left >= row.right) return;
      this.scroller().scrollBy({ top: box.bottom - top });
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
      if (scrollsOverflow(getComputedStyle(at))) return at;
    }
    return document.documentElement;
  }

  /** One walk up from the row: the nearest ancestor that lays it out (not `display: contents`)
   * and, when asked, the nearest below the body that scrolls it. */
  #holders(withScroller: boolean): {
    layout: CSSStyleDeclaration | null;
    scroller: Element | null;
  } {
    let layout: CSSStyleDeclaration | null = null;
    let scroller: Element | null = null;
    let seeking = withScroller;
    for (let at = flatParent(this); at && (!layout || seeking); at = flatParent(at)) {
      if (at === document.body) seeking = false;
      if (!(at instanceof Element)) continue;
      const style = getComputedStyle(at);
      if (!layout && style.display !== "contents") layout = style;
      if (seeking && scrollsOverflow(style)) {
        scroller = at;
        seeking = false;
      }
    }
    return { layout, scroller };
  }

  /** Sizes the strip below the row to the bottom padding of the scroller that holds it. The page
   * holds it with none. */
  #fitBelow(scroller: Element | null): void {
    const padding = scroller ? getComputedStyle(scroller).paddingBottom : "0px";
    this.renderRoot.querySelector<HTMLElement>(".below")!.style.height = padding;
    this.renderRoot.querySelector<HTMLElement>(".bar")!.style.setProperty("--below", padding);
  }

  #measure(scroller: Element | null): void {
    if (scroller === this.#measured) return;
    if (this.#measured) this.#resize.unobserve(this.#measured);
    if (scroller) this.#resize.observe(scroller);
    this.#measured = scroller;
  }

  /** With no slotted element and no red line, the row takes no room and covers nothing. */
  private syncEmpty(): void {
    const filled =
      (this.showError && errorLines(this.error).length > 0) ||
      [...this.renderRoot.querySelectorAll("slot")].some(
        (slot) => slot.assignedElements({ flatten: true }).length > 0,
      );
    this.toggleAttribute("data-actions-empty", !filled);
  }

  get #line(): Element | null {
    return this.renderRoot.querySelector(".bar > .form-message");
  }

  /** In a flex or grid container the gap above the row and its own top margin do not meet the
   * line's, so the line is told how much of its space they already give. */
  #fitSpaceAbove(layout?: CSSStyleDeclaration | null): void {
    const bar = this.renderRoot.querySelector<HTMLElement>(".bar")!;
    const style = this.#line ? (layout === undefined ? this.#holders(false).layout : layout) : null;
    if (!style || !/flex|grid/.test(style.display)) {
      bar.style.removeProperty("--space-above");
      return;
    }
    const above = (parseFloat(style.rowGap) || 0) + parseFloat(getComputedStyle(this).marginTop);
    bar.style.setProperty("--space-above", `${above}px`);
  }

  @property({ attribute: false }) jumpTargets: readonly HTMLElement[] = [];
  @state() private unseen: readonly HTMLElement[] = [];
  #targets?: IntersectionObserver;

  #watchTargets(): void {
    this.#targets?.disconnect();
    const first = this.jumpTargets[0];
    if (!first) {
      if (this.unseen.length) this.unseen = [];
      return;
    }
    // The modal scrolls its body separately from the footer.
    let root = flatParent(first);
    while (root && !(root instanceof Element && scrollsOverflow(getComputedStyle(root)))) {
      root = flatParent(root);
    }
    const body = root instanceof Element ? root : null;
    this.#targets = new IntersectionObserver(
      () => {
        const bottom = body
          ? body.getBoundingClientRect().top + body.clientTop + body.clientHeight
          : document.documentElement.clientHeight;
        this.unseen = this.jumpTargets.filter(
          (target) => target.getBoundingClientRect().top >= bottom,
        );
      },
      {
        root: body ?? document,
        // A long scroll can skip a heading entirely. Count passed headings as intersecting too.
        rootMargin: `${(body ?? document.documentElement).scrollHeight}px 0px 0px`,
        threshold: 0.001,
      },
    );
    for (const target of this.jumpTargets) this.#targets.observe(target);
  }

  protected override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has("jumpTargets") && this.isConnected) this.#watchTargets();
  }

  override updated(changed: Map<string, unknown>): void {
    this.syncEmpty();
    if (changed.has("error") || changed.has("showError")) this.#fitSpaceAbove();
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
    return html`
      <div class="bar" data-bar>
        ${
          this.unseen.length
            ? html`<button
                type="button"
                class="jump"
                @click=${() => {
                  const first = this.unseen[0]!;
                  first.scrollIntoView({ block: "start" });
                  first.focus({ preventScroll: true });
                }}
              >
                <wt-icon name="chevron-down" size="sm"></wt-icon
                >${this.unseen.map((target) => target.textContent.trim()).join(", ")}
              </button>`
            : nothing
        }
        <slot name="above" @slotchange=${this.syncEmpty}></slot>
        ${this.showError ? errorLines(this.error).map((line) => formMessage(line)) : nothing}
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
