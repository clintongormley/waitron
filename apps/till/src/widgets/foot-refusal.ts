import { css, html, LitElement } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { WtBannerHolds } from "@waitron/ui/src/components/wt-banner.js";
import { setFootMessageDrawing } from "@waitron/ui/src/components/wt-form-actions.js";
import {
  holds,
  nextStepIn,
  refusalBox,
  refusalStackStyles,
  roomUsed,
  scrollClear,
} from "./refusal-box.js";
import { scrollAreaOf } from "./row-text.js";
import { t } from "../i18n/t.js";

/** What a window remembers of ✕: each step of Pay draws a new row, so the box alone cannot. */
interface Shown {
  /** The words closed with ✕, until they go, change, or a button that retries is pressed. */
  closed?: string | undefined;
  boxes: Set<TillFootRefusal>;
}

const windows = new WeakMap<Element, Shown>();

const parentOf = (node: Node): Node | null =>
  node.parentNode instanceof ShadowRoot ? node.parentNode.host : node.parentNode;

/** The window holding `box`, or, for a row on a screen, the screen. */
function windowOf(box: Element): Element {
  for (let at = parentOf(box); at !== null; at = parentOf(at))
    if (at instanceof Element && at.localName === "wt-dialog") return at;
  const row = (box.getRootNode() as ShadowRoot).host ?? box;
  return (row.getRootNode() as ShadowRoot).host ?? row;
}

/** A window's steps where they stand above its foot rather than in it, marked
 * `data-refusal-steps`. A step sheet's are its own content, outside the dialog it draws. */
function stepsOf(window: Element): HTMLElement | undefined {
  const { host } = window.getRootNode() as ShadowRoot;
  const holder = host?.localName === "wt-step-sheet" ? host : window;
  for (const each of everyElement(holder))
    if (each instanceof HTMLElement && each.hasAttribute("data-refusal-steps")) return each;
  return undefined;
}

/** A press that tries again — the window's main button, or a greyed one that still answers taps —
 * brings a closed box back. */
function retries(event: Event): boolean {
  const button = event
    .composedPath()
    .find((node): node is Element => node instanceof Element && node.localName === "wt-button");
  if (button === undefined) return false;
  const variant = button.getAttribute("variant");
  return button.hasAttribute("unavailable") || variant === "primary" || variant === "danger";
}

/** Every element under `root`, through every shadow root. */
function* everyElement(root: ParentNode): Generator<Element> {
  for (const each of root.querySelectorAll("*")) {
    yield each;
    if (each.shadowRoot) yield* everyElement(each.shadowRoot);
  }
}

/** The error lines that `window`'s invalid fields name as their own. */
function* fieldErrors(window: Element): Generator<Element> {
  for (const field of everyElement(window)) {
    if (field.getAttribute("aria-invalid") !== "true") continue;
    const root = field.getRootNode() as Document | ShadowRoot;
    for (const id of (field.getAttribute("aria-describedby") ?? "").split(/\s+/)) {
      const error = id === "" ? null : root.getElementById(id);
      if (error) yield error;
    }
  }
}

const overlaps = (one: DOMRect, other: DOMRect) =>
  other.width > 0 &&
  other.height > 0 &&
  one.left < other.right &&
  other.left < one.right &&
  one.top < other.bottom &&
  other.top < one.bottom;

function shownIn(window: Element): Shown {
  let shown = windows.get(window);
  if (shown === undefined) {
    const created: Shown = { boxes: new Set() };
    shown = created;
    windows.set(window, created);
    window.addEventListener(
      "click",
      (event) => {
        if (created.closed === undefined || !retries(event)) return;
        created.closed = undefined;
        for (const box of created.boxes) box.requestUpdate();
      },
      { capture: true },
    );
    const recheck = () => requestAnimationFrame(() => created.boxes.forEach((box) => box.place()));
    for (const type of ["input", "change", "click"]) window.addEventListener(type, recheck);
  }
  return shown;
}

/** A refusal over a window's foot: the app's red box, floating above the foot's line. Its words are
 * its own content. */
@customElement("till-foot-refusal")
export class TillFootRefusal extends LitElement {
  static override styles = [
    refusalStackStyles,
    css`
      :host {
        display: block;
      }

      :host([hidden]) {
        display: none;
      }

      /* Kept in its place, unseen, so it can tell when no field's error lies under it. */
      :host([data-over-field]) {
        visibility: hidden;
      }
    `,
  ];

  /** False for a message that ends by itself: it has no ✕. */
  @property({ type: Boolean }) closable = true;
  @property() holds: WtBannerHolds = "sentence";

  #shown?: Shown;
  readonly #words = new MutationObserver(() => this.requestUpdate());
  #moves?: AbortController;
  readonly #resized = new ResizeObserver(() => this.#placeLater());

  /** The box leaves room under these to float in. */
  #steps: HTMLElement | undefined;
  /** The box's height and words, and the steps' height, when the next step was last scrolled clear. */
  #revealed = "";

  /** Scrolling the window's content or turning the screen can move a field's error under the box. */
  readonly #placeLater = (): void => {
    requestAnimationFrame(() => this.place());
  };

  get #said(): string {
    return (this.textContent ?? "").replace(/\s+/g, " ").trim();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (!this.hasAttribute("role")) this.setAttribute("role", "alert");
    this.#shown = shownIn(windowOf(this));
    this.#shown.boxes.add(this);
    this.#words.observe(this, { childList: true, subtree: true, characterData: true });
    const window = windowOf(this);
    this.#moves = new AbortController();
    const listening = { capture: true, passive: true, signal: this.#moves.signal };
    // A scroll event leaves no shadow root, so the window's own is listened to as well.
    for (const target of [window, window.shadowRoot])
      target?.addEventListener("scroll", this.#placeLater, listening);
    globalThis.addEventListener("resize", this.#placeLater, listening);
    this.#resized.observe(window);
    this.#steps = stepsOf(window);
    if (this.#steps === undefined) return;
    this.#resized.observe(this);
    this.#resized.observe(this.#steps);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#words.disconnect();
    this.#moves?.abort();
    this.#resized.disconnect();
    this.#leaveRoom();
    const shown = this.#shown!;
    shown.boxes.delete(this);
    // The window's next step draws its own box a little later; the words are gone only if no box
    // shows them by the next frame.
    requestAnimationFrame(() => {
      if (shown.closed === undefined || [...shown.boxes].some((box) => box.#said === shown.closed))
        return;
      shown.closed = undefined;
      for (const box of shown.boxes) box.requestUpdate();
    });
  }

  /** A form's summary is not drawn over a field's own error, which says the refusal there. */
  place(): void {
    const banner = this.shadowRoot?.querySelector("wt-banner");
    const over =
      banner != null &&
      this.#said === t("form.fix_fields") &&
      [...fieldErrors(windowOf(this))].some((error) =>
        overlaps(banner.getBoundingClientRect(), error.getBoundingClientRect()),
      );
    this.toggleAttribute("data-over-field", over);
    this.#clearSteps();
  }

  #clearSteps(): void {
    const steps = this.#steps;
    if (steps === undefined || !this.isConnected) return;
    if (this.hidden) return this.#leaveRoom();
    const height = this.offsetHeight;
    const tokens = getComputedStyle(this);
    const gap = parseFloat(tokens.getPropertyValue("--wt-space-2"));
    // As over the order screen's foot: past the box's shadow.
    const clear = parseFloat(tokens.getPropertyValue("--wt-space-4"));
    steps.style.marginBlockEnd = `${height + gap + clear}px`;
    const shown = `${height} ${steps.offsetHeight} ${this.#said}`;
    if (shown === this.#revealed) return;
    this.#revealed = shown;
    const step = nextStepIn(steps) ?? nextStepIn(steps, "wt-button, wt-choice-tile") ?? steps;
    // The step with its help line, where they share a `data-refusal-step`.
    const whole = step.closest<HTMLElement>("[data-refusal-step]") ?? step;
    scrollClear(whole, this.getBoundingClientRect().top - clear);
  }

  /** Takes away the room but for the part scrolled into, so the box going moves nothing above it. */
  #leaveRoom(): void {
    this.#revealed = "";
    const steps = this.#steps;
    const room = steps ? parseFloat(steps.style.marginBlockEnd) || 0 : 0;
    if (room === 0) return;
    const used = scrollAreaOf(steps!).scrollTop > 0 ? Math.min(room, roomUsed(steps!, room)) : 0;
    steps!.style.marginBlockEnd = used > 0 ? `${used}px` : "";
  }

  override updated(): void {
    requestAnimationFrame(() => this.place());
  }

  override willUpdate(): void {
    const shown = this.#shown;
    if (shown === undefined) return;
    if (shown.closed !== undefined && shown.closed !== this.#said) shown.closed = undefined;
    this.hidden = shown.closed !== undefined;
  }

  readonly #close = (): void => {
    const shown = this.#shown!;
    shown.closed = this.#said;
    for (const box of shown.boxes) box.requestUpdate();
  };

  override render() {
    return html`<div data-refusal-stack>
      ${refusalBox(
        { said: html`<slot></slot>`, close: this.closable ? this.#close : undefined },
        this.holds,
        "none",
      )}
    </div>`;
  }
}

setFootMessageDrawing(
  (message, { closable }) =>
    html`<till-foot-refusal .closable=${closable} holds=${holds({ said: message })}
      >${message}</till-foot-refusal
    >`,
);

declare global {
  interface HTMLElementTagNameMap {
    "till-foot-refusal": TillFootRefusal;
  }
}
