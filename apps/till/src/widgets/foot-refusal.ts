import { css, html, LitElement } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { WtBannerHolds } from "@waitron/ui/src/components/wt-banner.js";
import { setFootMessageDrawing } from "@waitron/ui/src/components/wt-form-actions.js";
import { composedContains } from "@waitron/ui/src/tabbable.js";
import {
  holds,
  nextStepIn,
  refusalBox,
  refusalStackStyles,
  roomUsed,
  scrollClear,
} from "./refusal-box.js";
import { areaTop, scrollAreaOf } from "./row-text.js";
import { t } from "../i18n/t.js";

/** What a window remembers of ✕: each step of Pay draws a new row, so the box alone cannot. */
interface Shown {
  /** The words closed with ✕, until they go, change, or a button that retries is pressed. */
  closed?: string | undefined;
  boxes: Set<TillFootRefusal>;
}

const windows = new WeakMap<Element, Shown>();

const STEPS = "wt-button, wt-choice-tile";

/** The step last pressed in each `data-refusal-steps`. Kept apart, so an approver's PIN, typed in
 * a window over it, does not replace it. */
const pressedIn = new WeakMap<Element, HTMLElement>();
globalThis.addEventListener(
  "click",
  (event) => {
    const path = event.composedPath().filter((node) => node instanceof HTMLElement);
    const steps = path.find((node) => node.hasAttribute("data-refusal-steps"));
    const step = path.find((node) => node.matches(STEPS));
    if (steps && step) pressedIn.set(steps, step);
  },
  { capture: true },
);

/** The step with its help line, where they share a `data-refusal-step`. */
const rowOf = (step: HTMLElement) => step.closest<HTMLElement>("[data-refusal-step]") ?? step;

/** The step in `steps` to scroll above `limit`: the lowest main button, else the lowest step. Where
 * that would scroll the step pressed out of view, the one pressed; where none was and it would
 * scroll a list's first button out of view, none. */
function stepToClear(steps: HTMLElement, limit: number): HTMLElement | undefined {
  const main = nextStepIn(steps);
  if (main !== undefined) return main;
  const lowest = nextStepIn(steps, STEPS);
  if (lowest === undefined) return steps;
  const pressed = pressedIn.get(steps);
  const own =
    pressed !== undefined && composedContains(steps, pressed) && pressed.checkVisibility()
      ? pressed
      : undefined;
  const kept =
    own ??
    [...everyElement(steps)].find(
      (node) => node.localName === "wt-button" && node.checkVisibility(),
    );
  const top = kept?.getBoundingClientRect().top ?? Infinity;
  const room = limit - areaTop(scrollAreaOf(steps));
  return rowOf(lowest).getBoundingClientRect().bottom - top > room ? own : lowest;
}

const parentOf = (node: Node): Node | null =>
  node.parentNode instanceof ShadowRoot ? node.parentNode.host : node.parentNode;

/** The window holding `box`, or, for a row on a screen, the screen. */
function windowOf(box: Element): Element {
  for (let at = parentOf(box); at !== null; at = parentOf(at))
    if (at instanceof Element && at.localName === "wt-dialog") return at;
  const row = (box.getRootNode() as ShadowRoot).host ?? box;
  return (row.getRootNode() as ShadowRoot).host ?? row;
}

/** Where `box`'s `window` can hold a next step above its foot, marked `data-refusal-steps`: what the
 * window is given to show, and what is drawn beside the row under the box. */
function stepPlaces(box: Element, window: Element): ParentNode[] {
  const { host } = window.getRootNode() as ShadowRoot;
  const row = (box.getRootNode() as ShadowRoot).host?.getRootNode();
  return [
    host?.localName === "wt-step-sheet" ? host : window,
    ...(row instanceof ShadowRoot && composedContains(window, row.host) ? [row] : []),
  ];
}

/** A press in `window` itself, not in one nested in it, that tries again — its main button, a step
 * above its foot, or a greyed button that still answers taps — brings a closed box back. */
function retries(event: Event, window: Element): boolean {
  const path = event.composedPath().filter((node) => node instanceof Element);
  const at = path.findIndex((node) => node.localName === "wt-button");
  const button = path[at];
  if (button === undefined) return false;
  const within = path.slice(at, path.indexOf(window));
  if (within.some((node) => node.localName === "wt-dialog")) return false;
  return (
    button.matches("[unavailable], [variant=primary], [variant=danger]") ||
    within.some((node) => node.hasAttribute("data-refusal-steps"))
  );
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
    const reopen = () => {
      if (created.closed === undefined) return;
      created.closed = undefined;
      for (const box of created.boxes) box.requestUpdate();
    };
    window.addEventListener("click", (event) => retries(event, window) && reopen(), {
      capture: true,
    });
    if (window.localName === "wt-dialog")
      new MutationObserver(reopen).observe(window, { attributeFilter: ["open"] });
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
  #stepPlaces: ParentNode[] = [];
  readonly #drawn = new MutationObserver(() => this.#findSteps());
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
    this.#stepPlaces = stepPlaces(this, window);
    for (const place of this.#stepPlaces)
      this.#drawn.observe(place, {
        childList: true,
        subtree: true,
        attributeFilter: ["data-refusal-steps"],
      });
    this.#findSteps();
  }

  #findSteps(): void {
    const steps = this.#stepPlaces
      .map((place) => place.querySelector<HTMLElement>("[data-refusal-steps]"))
      .find((found) => found !== null);
    if (steps === this.#steps) return;
    if (this.#steps !== undefined) {
      this.#resized.unobserve(this.#steps);
      this.#steps.style.marginBlockEnd = "";
    }
    this.#steps = steps;
    this.#revealed = "";
    if (steps === undefined) return;
    this.#resized.observe(this);
    this.#resized.observe(steps);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#words.disconnect();
    this.#moves?.abort();
    this.#resized.disconnect();
    this.#drawn.disconnect();
    this.#leaveRoom();
    this.#steps = undefined;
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
      [...fieldErrors(windowOf(this))].some(
        (error) =>
          error.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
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
    // Its words go in two frames after it is drawn, and can make it taller.
    if (this.shadowRoot!.querySelector("[slot=message]")?.assignedSlot == null)
      return this.#placeLater();
    const shown = `${height} ${steps.offsetHeight} ${this.#said}`;
    if (shown === this.#revealed) return;
    this.#revealed = shown;
    const limit = this.getBoundingClientRect().top - clear;
    const step = stepToClear(steps, limit);
    scrollClear(step && rowOf(step), limit);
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

  /** The window itself, or for a row on a page the row: neither answers a second press. */
  readonly #resting = (): Element =>
    windowOf(this).shadowRoot?.querySelector("dialog") ?? (this.getRootNode() as ShadowRoot).host;

  override render() {
    return html`<div data-refusal-stack>
      ${refusalBox(
        { said: html`<slot></slot>`, close: this.closable ? this.#close : undefined },
        { held: this.holds, role: "none", resting: this.#resting },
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
