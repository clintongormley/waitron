import {
  css,
  html,
  nothing,
  type ReactiveController,
  type ReactiveElement,
  type TemplateResult,
} from "lit";
import "@waitron/ui/src/components/wt-banner.js";
import { formMessage } from "@waitron/ui/src/components/wt-form-actions.js";
import type { WtBannerHolds } from "@waitron/ui/src/components/wt-banner.js";
import { drawnInside, modalOpen, onModalChange, openWindows } from "@waitron/ui/src/modal-layer.js";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { t } from "../i18n/t.js";
import type { PrintBill } from "../screens/print-bill.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import type { CounterError } from "../state/counter-error.js";
import { billUnsentText } from "../state/bill-unsent.js";
import { KEYBOARD_EVENT } from "../state/keyboard-inset.js";
import { saysPaymentOutcome } from "./disk-stop-screen.js";
import { errorNotice } from "./page-notices.js";
import { scrollAreaOf } from "./row-text.js";

/** Asked up the page by a screen that draws a foot; the app's {@link RefusalBox} answers in it. */
const ASK_EVENT = "refusal-box-ask";

interface Refusal {
  /** What tells this refusal from another raised in its place. */
  value: CounterError;
  said: string | TemplateResult;
  /** Ends this refusal; without one the box has no ✕. */
  close?: (() => void) | undefined;
}

/** A refusal's words, and a button on its own line under them. */
export const refusalPartStyles = css`
  .error-part {
    display: block;
  }

  .error-action {
    display: block;
    margin-top: var(--wt-space-2);
  }
`;

/** A stack of boxes, each static inside it, 8 px apart; only the boxes take presses, and each ✕'s
 * label opens upward, off the buttons below, and ends where ✕ ends. */
const refusalStackStyles = css`
  [data-refusal-stack] {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    pointer-events: none;
    --wt-floating-refusal-position: static;
    --wt-floating-refusal-font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
    --wt-icon-tooltip-above: 1;
    --wt-icon-tooltip-end: 1;
  }

  [data-refusal-stack] > wt-banner {
    pointer-events: auto;
  }

  [data-refusal-stack] .error-part + .error-part {
    border-top-color: var(--wt-color-danger-pulse-dim);
  }
`;

export const refusalBoxStyles = [
  refusalStackStyles,
  css`
    [data-refusal-stack] {
      position: fixed;
      left: calc(var(--till-foot-left) + var(--wt-space-3));
      width: calc(var(--till-foot-width) - 2 * var(--wt-space-3));
      z-index: 4;
    }

    [data-refusal-bands] {
      position: fixed;
      inset-inline: var(--wt-space-3);
      top: calc(var(--wt-space-3) + env(safe-area-inset-top));
      z-index: 10;
    }
  `,
];

/** Room under a screen's next step for the box to float in, so the step can be scrolled clear of it. */
export const refusalRoomStyles = css`
  .basket-cell[data-draft-pane]::after {
    content: "";
    display: block;
  }
  .basket-cell[data-draft-pane]::after,
  [data-bill-actions] {
    margin-block-end: var(--till-refusal-room, 0px);
  }
`;

/** The lowest primary button shown in `steps`, or the lowest match for `buttons`. */
const nextStepIn = (
  steps: Element,
  buttons = 'wt-button[variant="primary"]',
): HTMLElement | undefined =>
  [...matchesIn(steps, buttons)]
    .filter((button) => button.checkVisibility())
    .sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0];

/** Scrolls `step` up until it ends at `limit` or above. */
function scrollClear(step: HTMLElement | undefined, limit: number): void {
  const over = step ? step.getBoundingClientRect().bottom - limit : 0;
  if (over > 0) scrollAreaOf(step!).scrollBy({ top: over });
}

/** How much of the `room` left at the end of what `inside` scrolls in is scrolled into view. */
function roomUsed(inside: Element, room: number): number {
  const area = scrollAreaOf(inside);
  return Math.max(0, area.scrollTop + area.clientHeight - (area.scrollHeight - room));
}

export function pageRefusal(
  error: CounterError | undefined,
  boxUnreachable: boolean,
  nfcRefused: boolean,
): CounterError | undefined {
  if (error === "boot.error" && boxUnreachable) return undefined;
  return error ?? (nfcRefused ? "equipment.scan_not_available" : undefined);
}

/** The app's refusals: boxes floating above the foot a {@link RefusalFoot} reports, or lines it draws
 * in that foot, or red bands in the page while none is reported. */
export class RefusalBox implements ReactiveController {
  readonly #host: ReactiveElement;
  #from?: RefusalFoot;
  #foot?: HTMLElement;
  /** The app's error closed with ✕, which the disk-full stop screen still words the payment from;
   * the app forgets it when its error is next set. */
  closed?: CounterError | undefined;
  /** The app's error the person sees, or closed with ✕, while a foot is reported. */
  saying?: CounterError | undefined;
  /** What each place in the stack shows as a box. */
  #boxed: (CounterError | undefined)[] = [];
  #stopWatchingModals?: () => void;
  /** In the next frame: placing the box resizes both things watched, and the keyboard's event
   * reaches the app before the screen that moves the foot on it. */
  readonly #placeNext = () => void requestAnimationFrame(this.place);
  readonly #resize = new ResizeObserver(this.#placeNext);
  #stack: HTMLElement | null = null;
  /** The stack's height and words when its foot's next step was last scrolled clear of it. */
  #revealed = "";

  readonly #clear: () => void | false;

  /** A transient refusal clears without replacing the last closed app error. */
  constructor(host: ReactiveElement, clear: () => void | false) {
    this.#host = host;
    this.#clear = clear;
    host.addController(this);
  }

  hostConnected(): void {
    this.#host.addEventListener(ASK_EVENT, this.#answer);
    window.addEventListener("resize", this.#placeNext);
    window.addEventListener(KEYBOARD_EVENT, this.#placeNext);
    window.visualViewport?.addEventListener("scroll", this.#placeNext);
    this.#stopWatchingModals = onModalChange(() => {
      if (this.#host.renderRoot.querySelector("[data-refusal-bands]")) this.#host.requestUpdate();
    });
  }

  hostDisconnected(): void {
    this.#host.removeEventListener(ASK_EVENT, this.#answer);
    window.removeEventListener("resize", this.#placeNext);
    window.removeEventListener(KEYBOARD_EVENT, this.#placeNext);
    window.visualViewport?.removeEventListener("scroll", this.#placeNext);
    this.#stopWatchingModals?.();
    this.#resize.disconnect();
    this.#stack = null;
  }

  hostUpdated(): void {
    const stack = this.#host.renderRoot.querySelector<HTMLElement>("[data-refusal-stack]");
    if (stack !== this.#stack) {
      if (this.#stack !== null) this.#resize.unobserve(this.#stack);
      this.#stack = stack;
      if (stack !== null) this.#resize.observe(stack);
    }
    this.place();
  }

  readonly #answer = (event: Event): void => {
    event.stopPropagation();
    (event as CustomEvent<{ box?: RefusalBox }>).detail.box = this;
  };

  report(from: RefusalFoot, foot: HTMLElement | undefined): void {
    this.#from = from;
    if (foot !== this.#foot) {
      if (this.#foot !== undefined) this.#resize.unobserve(this.#foot);
      this.#foot = foot;
      if (foot !== undefined) this.#resize.observe(foot);
    }
    this.#host.requestUpdate();
  }

  /** Once the app has drawn what it last changed. */
  readonly drawn = (): Promise<unknown> => this.#host.updateComplete;

  leave(from: RefusalFoot): void {
    if (from !== this.#from) return;
    this.report(from, undefined);
    this.#from = undefined;
  }

  readonly place = (): void => {
    const stack = this.#stack;
    const foot = this.#foot;
    const { style } = this.#host;
    if (foot === undefined) {
      style.removeProperty("--till-foot-left");
      style.removeProperty("--till-foot-width");
    } else {
      const left = foot.getBoundingClientRect().left + foot.clientLeft;
      style.setProperty("--till-foot-left", `${left}px`);
      style.setProperty("--till-foot-width", `${foot.clientWidth}px`);
    }
    if (stack === null || foot === undefined) {
      style.removeProperty("--till-refusal-top");
      this.#leaveRoom(style, foot !== undefined);
      this.#revealed = "";
      return;
    }
    const dragging = foot.querySelector("till-drag-bin") !== null;
    stack.style.visibility = dragging ? "hidden" : "";
    const height = stack.offsetHeight;
    const tokens = getComputedStyle(foot);
    const gap = parseFloat(tokens.getPropertyValue("--wt-space-2"));
    // The box's shadow (`--wt-shadow-2`: 0 8px 24px) reaches at most 16 px above it.
    const clear = parseFloat(tokens.getPropertyValue("--wt-space-4"));
    const bottom = innerHeight - foot.getBoundingClientRect().top + gap;
    stack.style.bottom = `${bottom}px`;
    style.setProperty("--till-refusal-top", `${bottom + height}px`);
    style.setProperty("--till-refusal-room", `${height + gap + clear}px`);
    const shown = `${height} ${stack.textContent}`;
    if (dragging || shown === this.#revealed) return;
    this.#revealed = shown;
    scrollClear(this.#from?.nextStep(), innerHeight - bottom - height - clear);
  };

  /** Takes away the room under the next step but for the part the page is scrolled into, so the
   * box going moves nothing. */
  #leaveRoom(style: CSSStyleDeclaration, footShown: boolean): void {
    const room = parseFloat(style.getPropertyValue("--till-refusal-room"));
    const step = footShown && room > 0 ? this.#from?.nextStep() : undefined;
    const used = step ? roomUsed(step, room) : 0;
    if (used > 0) style.setProperty("--till-refusal-room", `${used}px`);
    else style.removeProperty("--till-refusal-room");
  }

  /** The person changed a dish, their next action: what was refused before it goes, except what
   * became of a payment, which a dish does nothing about. */
  dishChanged(
    printBill: Pick<PrintBill, "errorShown" | "closeError">,
    error: CounterError | undefined,
  ): void {
    if (printBill.errorShown() !== undefined) printBill.closeError();
    if (error !== undefined && error !== "boot.error" && !saysPaymentOutcome(error)) this.#clear();
  }

  /** `wordsOf` words an error: Print bill's, and the app's own. With a
   * foot reported, one raised while a window is open is a band over the page's top until the window
   * closes. */
  render(
    wordsOf: (error: CounterError) => string | TemplateResult,
    printBill: Pick<PrintBill, "errorShown" | "closeError"> | undefined,
    error: CounterError | undefined,
  ) {
    const unsent = this.#from?.unsent === true ? billUnsentText() : undefined;
    const endUnsent = () => this.#from?.sayUnsent(false);
    const said = error && wordsOf(error);
    const closeError = () => {
      if (this.#clear() !== false) this.closed = error;
      if (said === unsent) endUnsent();
    };
    const printError = printBill?.errorShown();
    const shown: (Refusal | undefined)[] = [
      printError && {
        value: printError,
        said: wordsOf(printError),
        close: () => printBill!.closeError(),
      },
      // Retry and the PIN screen also read `boot.error`.
      error && {
        value: error,
        said: said!,
        close: error === "boot.error" ? undefined : closeError,
      },
    ];
    if (unsent !== undefined && !shown.some((refusal) => refusal?.said === unsent))
      shown.push({ value: "bill_pay.unsent", said: unsent, close: endUnsent });
    const saying = this.#foot === undefined ? undefined : (error ?? this.closed);
    if (saying !== this.saying) {
      this.saying = saying;
      this.#from?.changed();
    }
    if (this.#foot === undefined) {
      this.#from?.show([]);
      return html`${shown.map((refusal) => (refusal ? errorNotice(refusal.said) : nothing))}`;
    }
    const covered = modalOpen();
    const boxes = shown.map((refusal, at) =>
      covered && refusal?.value !== this.#boxed[at] ? undefined : refusal,
    );
    this.#boxed = boxes.map((refusal) => refusal?.value);
    const bands = shown.filter((refusal, at) => refusal !== boxes[at]);
    const lines = this.#from?.drawsLine === true;
    this.#from?.show(
      lines ? boxes.flatMap((refusal) => (refusal ? linesOf(refusal, wordsOf) : [])) : [],
    );
    return html`${
      lines || boxes.every((refusal) => refusal === undefined)
        ? nothing
        : html`<div data-refusal-stack>
            ${boxes.map((refusal) =>
              refusal ? refusalBox(refusal, { resting: () => this.#foot }) : nothing,
            )}
          </div>`
    }${
      bands.length === 0
        ? nothing
        : html`<div data-refusal-bands>${bands.map((refusal) => errorNotice(refusal!.said))}</div>`
    }`;
  }
}

/** A refusal that says two things is two lines, each with its own sign. */
function linesOf(
  refusal: Refusal,
  wordsOf: (error: CounterError) => string | TemplateResult,
): Refusal[] {
  const { value } = refusal;
  if (typeof value !== "object" || !("lateChange" in value) || value.also === undefined)
    return [refusal];
  return [
    { ...refusal, said: wordsOf({ lateChange: value.lateChange }) },
    { ...refusal, said: wordsOf(value.also) },
  ];
}

type Drawn = Omit<Refusal, "value"> & { value?: CounterError | undefined };

/** `errorText` words a refusal shown by its code with nothing more than a link. */
const holds = ({ value, said }: Drawn): WtBannerHolds =>
  typeof said === "string" || (typeof value === "object" && "code" in value) ? "sentence" : "parts";

/** `role` replaces the box's own `alert` where an element around it is the alert. `resting` takes the
 * focus a press left on ✕, which would otherwise be lost to the page as the box goes. */
export const refusalBox = (
  refusal: Drawn,
  {
    held = holds(refusal),
    role,
    resting,
  }: { held?: WtBannerHolds; role?: string; resting: () => Element | undefined },
) =>
  html`<wt-banner
    class="error"
    variant="floating-dismissible"
    role=${role ?? nothing}
    holds=${held}
    close-label=${refusal.close ? t("refusal.close_message") : ""}
    @wt-close=${(event: Event) => {
      event.stopPropagation();
      const rest = resting();
      if (
        rest instanceof HTMLElement &&
        composedContains(event.currentTarget as Element, deepActiveElement())
      ) {
        rest.tabIndex = -1;
        rest.focus({ preventScroll: true });
      }
      refusal.close?.();
    }}
    ><span slot="message">${refusal.said}</span></wt-banner
  >`;

/** Tells the app which of a screen's elements matching `feet` is the foot now showing, and holds
 * whether the screen's quiet Pay was tapped, in a place of its own so it replaces no other refusal.
 * With `drawsLine`, the screen draws the app's refusals as {@link lines} in its foot, and the next
 * press on it, outside a window it opened over itself, ends those it can. */
export class RefusalFoot implements ReactiveController {
  readonly #host: ReactiveElement;
  readonly #feet: string;
  readonly #steps: string;
  readonly #targets: string | undefined;
  readonly drawsLine: boolean;
  #box?: RefusalBox | undefined;
  #foot?: HTMLElement | undefined;
  #lines: readonly Refusal[] = [];
  /** New lines are drawn and the screen's next step not yet scrolled clear of the foot. */
  #unrevealed = false;
  unsent = false;

  /** `steps` holds the screen's next step: the lowest primary button shown in it, or the lowest
   * match for `targets`. */
  constructor(
    host: ReactiveElement,
    feet: string,
    steps: string,
    { targets, drawsLine = false }: { targets?: string; drawsLine?: boolean } = {},
  ) {
    this.#host = host;
    this.#feet = feet;
    this.#steps = steps;
    this.#targets = targets;
    this.drawsLine = drawsLine;
    host.addController(this);
  }

  hostConnected(): void {
    const detail: { box?: RefusalBox } = {};
    this.#host.dispatchEvent(new CustomEvent(ASK_EVENT, { detail, bubbles: true, composed: true }));
    this.#box = detail.box;
    this.#host.renderRoot.addEventListener("transitionend", this.#moved);
    if (!this.drawsLine) return;
    // Capturing, so the press's own action can raise a refusal again before anything is drawn.
    this.#host.addEventListener("click", this.#pressed, true);
    this.#host.addEventListener("click", this.#pressedLine);
  }

  hostDisconnected(): void {
    this.#host.removeEventListener("click", this.#pressed, true);
    this.#host.removeEventListener("click", this.#pressedLine);
    this.#host.renderRoot.removeEventListener("transitionend", this.#moved);
    this.#foot = undefined;
    this.#box?.leave(this);
    this.#box = undefined;
  }

  hostUpdated(): void {
    const foot = this.#shown(this.#feet);
    if (foot === this.#foot) this.#box?.place();
    else this.#box?.report(this, (this.#foot = foot));
    if (!this.#unrevealed || foot === undefined) return;
    this.#unrevealed = false;
    // In the next frame, once what the screen holds (Pay's Confirm payment) has drawn its next step.
    requestAnimationFrame(() => {
      if (foot.isConnected) scrollClear(this.nextStep(), foot.getBoundingClientRect().top);
    });
  }

  #shown(selector: string): HTMLElement | undefined {
    return [...this.#host.renderRoot.querySelectorAll<HTMLElement>(selector)].find(
      (each) => each.closest("[hidden], [inert]") === null,
    );
  }

  readonly #moved = (): void => this.#box?.place();

  /** A press on a line, or on a button in it, ends the lines it was on only once the press has
   * reached its button: ended first, the line would be gone, and its button's event with it, before
   * the button heard the press. Those the button's own action replaced stay: a scripted click
   * reaches this listener before the app has drawn what the button changed, so it waits for that. */
  #pressOnLine?: { event: Event; lines: readonly Refusal[] } | undefined;

  readonly #pressed = (event: Event): void => {
    const root = this.#host.renderRoot;
    const path = event.composedPath();
    if (this.#inWindowOver(path)) {
      this.#pressOnLine = undefined;
      return;
    }
    const onLine = path.some(
      (node) =>
        node instanceof HTMLElement &&
        node.classList.contains("form-message") &&
        node.getRootNode() === root,
    );
    this.#pressOnLine = onLine ? { event, lines: this.#lines } : undefined;
    if (!onLine) this.#end(this.#lines);
  };

  /** Whether `path` passes through a window the screen opened over itself. */
  #inWindowOver(path: EventTarget[]): boolean {
    return openWindows().some((window) => path.includes(window) && drawnInside(window, this.#host));
  }

  readonly #pressedLine = async (event: Event): Promise<void> => {
    const pressed = this.#pressOnLine;
    if (pressed?.event !== event) return;
    this.#pressOnLine = undefined;
    await this.#box?.drawn();
    this.#end(pressed.lines.filter((line) => this.#lines.some((now) => now.value === line.value)));
  };

  #end(lines: readonly Refusal[]): void {
    for (const close of new Set(lines.map((line) => line.close))) close?.();
  }

  /** The app's refusals for this foot to draw. */
  show(lines: readonly Refusal[]): void {
    const before = this.#lines;
    this.#lines = lines;
    const same = (each: (line: Refusal, other: Refusal) => boolean) =>
      lines.length === before.length && lines.every((line, at) => each(line, before[at]!));
    if (!same((line, other) => line.value === other.value)) this.#unrevealed = lines.length > 0;
    else if (same((line, other) => sameWords(line.said, other.said))) return;
    this.#host.requestUpdate();
  }

  /** The app's refusals, each the shared red line for a foot bar's message slot. */
  get lines(): TemplateResult | typeof nothing {
    return this.#lines.length === 0
      ? nothing
      : html`${this.#lines.map((line) => formMessage(line.said, "message"))}`;
  }

  /** Whether the app's refusal says `error`, or did until the person ended it. */
  says(error: CounterError): boolean {
    return this.#box?.saying === error;
  }

  changed(): void {
    this.#host.requestUpdate();
  }

  nextStep(): HTMLElement | undefined {
    const steps = this.#shown(this.#steps);
    return steps && nextStepIn(steps, this.#targets);
  }

  sayUnsent(unsent: boolean): void {
    if (unsent === this.unsent) return;
    this.unsent = unsent;
    this.#box?.report(this, this.#foot);
  }
}

const isTemplate = (value: unknown): value is TemplateResult =>
  typeof value === "object" && value !== null && "strings" in value && "values" in value;

/** Words drawn alike. A handler in them acts on the refusal's own value, which the caller has
 * already found unchanged, so a handler made anew at the app's render changes nothing drawn. */
function sameWords(one: unknown, other: unknown): boolean {
  if (one === other) return true;
  if (typeof one === "function") return typeof other === "function";
  if (Array.isArray(one))
    return (
      Array.isArray(other) &&
      one.length === other.length &&
      one.every((each, at) => sameWords(each, other[at]))
    );
  return (
    isTemplate(one) &&
    isTemplate(other) &&
    one.strings === other.strings &&
    one.values.every((value, at) => sameWords(value, other.values[at]))
  );
}

/** What matches `selector` in `root`, through the shadow roots of what it holds. */
function* matchesIn(root: Element | ShadowRoot, selector: string): Generator<HTMLElement> {
  for (const node of root.querySelectorAll<HTMLElement>("*")) {
    if (node.matches(selector)) yield node;
    if (node.shadowRoot !== null) yield* matchesIn(node.shadowRoot, selector);
  }
}

export function endingRefusals(
  order: WorkingOrderStore,
  dishEdited: () => void,
): WorkingOrderStore {
  order.on("edited", dishEdited);
  return order;
}
