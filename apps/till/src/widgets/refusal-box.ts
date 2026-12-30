import type { CaptureWarning } from "../api/payments-api.js";
import {
  css,
  html,
  nothing,
  type ReactiveController,
  type ReactiveElement,
  type TemplateResult,
} from "lit";
import { ref } from "lit/directives/ref.js";
import "@waitron/ui/src/components/wt-banner.js";
import { formMessage, formMessageStyles } from "@waitron/ui/src/components/wt-form-actions.js";
import type { WtBannerHolds } from "@waitron/ui/src/components/wt-banner.js";
import { drawnInside, modalOpen, onModalChange, openWindows } from "@waitron/ui/src/modal-layer.js";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { t } from "../i18n/t.js";
import type { PrintBill } from "../screens/print-bill.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import type { PayNotice } from "./pay-equipment.js";
import type { CounterError } from "../state/counter-error.js";
import { billUnsentText } from "../state/bill-unsent.js";
import { KEYBOARD_EVENT } from "@waitron/ui/src/keyboard-inset.js";
import { saysPaymentOutcome } from "./disk-stop-screen.js";
import { scrollAreaOf } from "./row-text.js";

/** Asked up the page by a screen that draws a foot; the app's {@link RefusalBox} answers in it. */
const ASK_EVENT = "refusal-box-ask";

interface Refusal {
  /** What tells this refusal from another raised in its place. */
  value: CounterError | PayNotice | CaptureWarning | ReadonlyMap<string, unknown>;
  said: string | TemplateResult;
  /** Ends this refusal; without one the box has no ✕ and a press on a screen that draws lines leaves it. */
  close?: (() => void) | undefined;
}

/** A refusal's words, and a button on its own line under them. */
export const refusalPartStyles = css`
  .error-part {
    display: block;
  }

  .error-part + .error-part {
    margin-top: var(--wt-space-2);
    padding-top: var(--wt-space-2);
    border-top: 1px solid currentColor;
  }

  .error-action {
    display: block;
    margin-top: var(--wt-space-2);
  }
`;

/** A stack of boxes, each static inside it, 8 px apart; only the boxes take presses, and each ✕'s
 * label opens upward, off the buttons below, and ends where ✕ ends. */
export const refusalStackStyles = css`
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

export const localRefusalStyles = [
  refusalStackStyles,
  css`
    :host(till-station-today) {
      --opening-offset: var(--board-messages, 0px);
    }
    [data-local-refusals] {
      width: auto;
      position: fixed;
      inset-inline: var(--wt-space-3);
      bottom: calc(
        var(--opening-offset, 0px) + var(--wt-space-2) + var(--wt-till-page-bottom, 0px) +
          max(
            var(--wt-floor-controls-height, 0px),
            var(--wt-order-dock-height, 0px),
            env(safe-area-inset-bottom)
          )
      );
      z-index: 4;
    }
  `,
];

const stopMeasuring = new WeakMap<HTMLElement, () => void>();
/** Keep the same ref across redraws. Removing the scroll room even briefly moves the last card. */
function boardRoom(this: HTMLElement, stack?: Element) {
  stopMeasuring.get(this)?.();
  if (!stack) return;
  const opening = this.localName === "till-station-today";
  const name = opening ? "--opening-messages" : "--board-messages";
  let screen: HTMLElement | null = null;
  const resize = new ResizeObserver(([entry]) => {
    screen = (opening ? this : stack).closest<HTMLElement>(".screen");
    screen?.style.setProperty(name, `calc(${entry!.contentRect.height}px + var(--wt-space-2))`);
  });
  resize.observe(stack);
  stopMeasuring.set(this, () => {
    resize.disconnect();
    screen?.style.removeProperty(name);
    stopMeasuring.delete(this);
  });
}

export const localRefusals = (...messages: (TemplateResult | typeof nothing)[]) =>
  messages.every((message) => message === nothing)
    ? nothing
    : html`<div ${ref(boardRoom)} data-local-refusals data-refusal-stack>${messages}</div>`;

export const refusalBoxStyles = [
  refusalStackStyles,
  formMessageStyles,
  css`
    [data-refusal-stack] {
      position: fixed;
      left: calc(var(--till-foot-left, 0px) + var(--wt-space-3));
      width: calc(var(--till-foot-width, 100%) - 2 * var(--wt-space-3));
      z-index: 4;
    }
  `,
];

/** The lowest primary button shown in `steps`. */
const nextStepIn = (steps: Element): HTMLElement | undefined =>
  [...matchesIn(steps, 'wt-button[variant="primary"]')]
    .filter((button) => button.checkVisibility())
    .sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0];

/** Scrolls `step` up until it ends at `limit` or above. */
function scrollClear(step: HTMLElement | undefined, limit: number): void {
  const over = step ? step.getBoundingClientRect().bottom - limit : 0;
  if (over > 0) scrollAreaOf(step!).scrollBy({ top: over });
}

export function pageRefusal(
  error: CounterError | undefined,
  bootShown: boolean,
  nfcRefused: boolean,
): CounterError | undefined {
  if (error === "boot.error" && bootShown) return undefined;
  return error ?? (nfcRefused ? "equipment.scan_not_available" : undefined);
}

/** The app's refusals: boxes floating above the foot a {@link RefusalFoot} reports, or lines it draws
 * in that foot. The floor draws its own stack including the app’s boxes. */
export class RefusalBox implements ReactiveController {
  readonly #host: ReactiveElement;
  // Opening a table leaves the floor mounted. It won't report its unchanged bar again on return.
  readonly #feet = new Map<RefusalFoot, HTMLElement>();
  #from?: RefusalFoot | undefined;
  #foot?: HTMLElement;
  /** The app's error the person ended (✕ on the box, or the next press where its screen draws
   * lines), which the disk-full stop screen still words the payment from; the app forgets it when
   * its error is next set. */
  closed?: CounterError | undefined;
  /** The app's error the person sees, or ended, while a foot is reported. */
  saying?: CounterError | undefined;
  /** What each place in the stack shows as a box. */
  #boxed: (Refusal["value"] | undefined)[] = [];
  #waiting = false;
  #stopWatchingModals?: () => void;
  /** In the next frame: placing the box resizes both things watched, and the keyboard's event
   * reaches the app before the screen that moves the foot on it. */
  readonly #placeNext = () => void requestAnimationFrame(this.place);
  readonly #resize = new ResizeObserver(this.#placeNext);
  #tabCovered = false;
  #stack: HTMLElement | null = null;
  /** The stack's height and words when its foot's next step was last scrolled clear of it. */
  #revealed = "";

  readonly #clear: () => void | false;

  /** A transient refusal clears without replacing the last closed app error. */
  constructor(
    host: ReactiveElement,
    clear: () => void | false,
    readonly afterPlacement?: () => void,
  ) {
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
      if (this.#waiting) this.#host.requestUpdate();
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
    if (foot === undefined) this.#feet.delete(from);
    else this.#feet.set(from, foot);
    const screens = [...this.#feet.keys()];
    this.#from = screens.find((screen) => screen.inDrill) ?? screens.at(-1);
    foot = this.#from && this.#feet.get(this.#from);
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
    this.report(from, undefined);
  }

  readonly place = (): void => {
    const stack = this.#stack;
    const foot = this.#foot;
    const { style } = this.#host;
    if (foot === undefined || this.#from?.inStack || this.#tabCovered) {
      const box = foot && !this.#tabCovered ? this.#from?.floatingBox : undefined;
      if (box?.isConnected)
        style.setProperty(
          "--till-foot-above",
          `${innerHeight - box.getBoundingClientRect().top + 8}px`,
        );
      else style.removeProperty("--till-foot-above");
      style.removeProperty("--till-foot-left");
      style.removeProperty("--till-foot-width");
    } else {
      const bounds = foot.getBoundingClientRect();
      const top = foot.matches(".loading-screen") ? bounds.bottom : bounds.top;
      const left = bounds.left + foot.clientLeft;
      const gap = foot.matches(".order-dock") ? 10 : 8;
      const refusal = stack ? stack.offsetHeight + 8 : 0;
      style.setProperty("--till-foot-above", `${innerHeight - top + gap + refusal}px`);
      style.setProperty("--till-foot-left", `${left}px`);
      style.setProperty("--till-foot-width", `${foot.clientWidth}px`);
    }
    this.afterPlacement?.();
    if (stack === null) {
      this.#revealed = "";
      return;
    }
    const height = stack.offsetHeight;
    if (foot === undefined) return;
    const tokens = getComputedStyle(foot);
    const gap = parseFloat(tokens.getPropertyValue("--wt-space-2"));
    // The box's shadow (`--wt-shadow-2`: 0 8px 24px) reaches at most 16 px above it.
    const clear = parseFloat(tokens.getPropertyValue("--wt-space-4"));
    const bounds = foot.getBoundingClientRect();
    const bottom =
      innerHeight - (foot.matches(".loading-screen") ? bounds.bottom : bounds.top) + gap;
    stack.style.bottom = `${bottom}px`;
    const shown = `${height} ${stack.textContent}`;
    if (shown === this.#revealed) return;
    this.#revealed = shown;
    scrollClear(this.#from?.nextStep(), innerHeight - bottom - height - clear);
  };

  /** The person changed a dish, their next action: what was refused before it goes, except what
   * became of a payment, which a dish does nothing about. */
  dishChanged(
    printBill: Pick<PrintBill, "errorShown" | "closeError">,
    error: CounterError | undefined,
  ): void {
    const printError = printBill.errorShown();
    const [visiblePrint, visibleApp] = this.#boxed;
    if (printError !== undefined && (!this.#waiting || printError === visiblePrint))
      printBill.closeError();
    if (this.#waiting && error !== visibleApp) return;
    if (error !== undefined && error !== "boot.error" && !saysPaymentOutcome(error)) this.#clear();
  }

  render(
    wordsOf: (error: CounterError) => string | TemplateResult,
    printBill: Pick<PrintBill, "errorShown" | "closeError"> | undefined,
    error: CounterError | undefined,
    tabCovered = false,
    ...additional: (Refusal | undefined)[]
  ) {
    // The shell keeps the tab mounted behind a drill-in. Its foot belongs to the hidden tab.
    this.#tabCovered = tabCovered && !this.#from?.inDrill;
    const foot = this.#tabCovered ? undefined : this.#foot;
    const unsent = !tabCovered && this.#from?.unsent === true ? billUnsentText() : undefined;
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
      ...additional,
    ];
    if (unsent !== undefined && !shown.some((refusal) => refusal?.said === unsent))
      shown.push({ value: "bill_pay.unsent", said: unsent, close: endUnsent });
    const saying = foot === undefined ? undefined : (error ?? this.closed);
    if (saying !== this.saying) {
      this.saying = saying;
      this.#from?.changed();
    }
    const covered = modalOpen();
    const boxes = shown.map((refusal, at) =>
      covered && refusal?.value !== this.#boxed[at] ? undefined : refusal,
    );
    this.#boxed = boxes.map((refusal) => refusal?.value);
    this.#waiting = shown.some((refusal, at) => refusal !== boxes[at]);
    const visible = boxes.filter((box): box is Refusal => box !== undefined);
    const from = this.#from;
    if (foot && !foot.matches(".loading-screen") && (from?.drawsLine || from?.inStack)) {
      // An order keeps its recovery actions mounted behind the window. Floating boxes wait.
      from.show(
        from.inStack ? visible : shown.flatMap((box) => (box ? linesOf(box, wordsOf) : [])),
      );
      return nothing;
    }
    from?.show([]);
    if (!foot)
      return visible
        .flatMap((box) => linesOf(box, wordsOf))
        .map((line) => html`<div class="page-notice error">${formMessage(line.said)}</div>`);
    return visible.length === 0
      ? nothing
      : html`<div data-refusal-stack>
          ${visible.map((box) => refusalBox(box, { resting: () => this.#foot }))}
        </div>`;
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

const MISSING_SECTION = "menu-section-missing";

/** The order foot cancels the event when it takes the message. */
export const reportMissingSection = (menu: HTMLElement, missing: boolean): boolean =>
  menu.dispatchEvent(
    new CustomEvent(MISSING_SECTION, {
      detail: missing,
      bubbles: true,
      composed: true,
      cancelable: true,
    }),
  ) && missing;

export const missingSectionBox = (menu: HTMLElement, close: () => void) =>
  localRefusals(refusalBox({ said: t("menu.not_found"), close }, { resting: () => menu }));

type Drawn = Omit<Refusal, "value"> & { action?: string; value?: Refusal["value"] | undefined };

/** `errorText` words a refusal shown by its code with nothing more than a link. */
const holds = ({ value, said }: Drawn): WtBannerHolds =>
  typeof said === "string" || (typeof value === "object" && "code" in value) ? "sentence" : "parts";

/** `resting` takes the focus a press left on ✕, which would otherwise be lost to the page as the box
 * goes. */
export const refusalBox = (
  refusal: Drawn,
  { resting }: { resting: () => HTMLElement | undefined },
) =>
  html`<wt-banner
    class="error"
    variant="floating-dismissible"
    tone="error"
    data-refusal=${refusal.action ?? nothing}
    holds=${holds(refusal)}
    close-label=${refusal.close ? t("refusal.close_message") : ""}
    @wt-close=${(event: Event) => {
      event.stopPropagation();
      const rest = resting();
      if (
        rest !== undefined &&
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
  readonly #steps: string | undefined;
  readonly drawsLine: boolean;
  readonly inStack: boolean;
  #box?: RefusalBox | undefined;
  #foot?: HTMLElement | undefined;
  #lines: readonly Refusal[] = [];
  /** New lines are drawn and the screen's next step not yet scrolled clear of the foot. */
  #unrevealed = false;
  unsent = false;

  /** `steps` holds the screen's next step, the lowest primary button shown in it, which a refusal
   * scrolls clear of itself; without it nothing is scrolled. */
  constructor(
    host: ReactiveElement,
    feet: string,
    {
      steps,
      drawsLine = false,
      inStack = false,
    }: { steps?: string | undefined; drawsLine?: boolean; inStack?: boolean } = {},
  ) {
    this.#host = host;
    this.#feet = feet;
    this.#steps = steps;
    this.drawsLine = drawsLine;
    this.inStack = inStack;
    host.addController(this);
  }

  hostConnected(): void {
    const detail: { box?: RefusalBox } = {};
    this.#host.dispatchEvent(new CustomEvent(ASK_EVENT, { detail, bubbles: true, composed: true }));
    this.#box = detail.box;
    this.#host.renderRoot.addEventListener("transitionend", this.#moved);
    if (!this.drawsLine) return;
    this.#host.addEventListener(MISSING_SECTION, this.#missingSection);
    // Capturing, so the press's own action can raise a refusal again before anything is drawn.
    this.#host.addEventListener("click", this.#pressed, true);
    this.#host.addEventListener("click", this.#pressedLine);
  }

  hostDisconnected(): void {
    this.#missing = false;
    this.#host.removeEventListener(MISSING_SECTION, this.#missingSection);
    this.#host.removeEventListener("click", this.#pressed, true);
    this.#host.removeEventListener("click", this.#pressedLine);
    this.#host.renderRoot.removeEventListener("transitionend", this.#moved);
    this.#foot = undefined;
    this.#box?.leave(this);
    this.#box = undefined;
  }

  hostUpdated(): void {
    const foot = this.#host.hidden ? undefined : this.#shown(this.#feet);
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

  floatingBox?: HTMLElement | undefined;

  placeAbove(box?: HTMLElement): void {
    this.floatingBox = box;
    this.#box?.place();
  }

  readonly #moved = (): void => this.#box?.place();

  /** A press on a line, or on a button in it, ends the lines it was on only once the press has
   * reached its button: ended first, the line would be gone, and its button's event with it, before
   * the button heard the press. Those the button's own action replaced stay: a scripted click
   * reaches this listener before the app has drawn what the button changed, so it waits for that. */
  #pressOnLine?: { event: Event; lines: readonly Refusal[] } | undefined;

  #missing = false;

  readonly #missingSection = (event: Event): void => {
    if (!(event as CustomEvent<boolean>).detail) {
      this.#clearMissing();
      return;
    }
    if (!this.#foot || this.#foot.matches(".loading-screen")) return;
    event.preventDefault();
    this.#missing = true;
    this.#host.requestUpdate();
  };

  #clearMissing(): void {
    if (this.#missing) {
      this.#missing = false;
      this.#host.requestUpdate();
    }
  }

  readonly #pressed = (event: Event): void => {
    const foot = this.#foot;
    const path = event.composedPath();
    if (this.#inWindowOver(path)) {
      this.#pressOnLine = undefined;
      return;
    }
    this.#clearMissing();
    const onLine = path.some(
      (node) =>
        node instanceof HTMLElement &&
        node.classList.contains("form-message") &&
        foot !== undefined &&
        composedContains(foot, node),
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

  clearForMenu(): void {
    this.#clearMissing();
    this.#end(this.#lines);
  }

  #end(lines: readonly Refusal[]): void {
    for (const close of new Set(lines.map((line) => line.close))) close?.();
  }

  /** The app's refusals for this foot to draw. */
  show(lines: readonly Refusal[]): void {
    const before = this.#lines;
    this.#lines = lines;
    const same = (each: (line: Refusal, other: Refusal) => boolean) =>
      lines.length === before.length && lines.every((line, at) => each(line, before[at]!));
    if (!same((line, other) => line.value === other.value))
      this.#unrevealed = this.#steps !== undefined && lines.length > 0;
    else if (same((line, other) => sameWords(line.said, other.said))) return;
    this.#host.requestUpdate();
  }

  get inDrill() {
    return this.#host.slot === "drill" && !this.#host.hidden;
  }

  get boxes() {
    return this.#lines.map((box) => refusalBox(box, { resting: () => this.#foot }));
  }

  /** The app's refusals, each the shared red line for a foot bar's message slot. */
  get lines(): TemplateResult | typeof nothing {
    if (!this.#missing && this.#lines.length === 0) return nothing;
    return html`${this.#lines.map((line) => formMessage(line.said, "message"))}
    ${this.#missing ? formMessage(t("menu.not_found"), "message") : nothing}`;
  }

  /** Whether the app's refusal says `error`, or did until the person ended it. */
  says(error: CounterError): boolean {
    return this.#box?.saying === error;
  }

  changed(): void {
    this.#host.requestUpdate();
  }

  nextStep(): HTMLElement | undefined {
    const steps = this.#steps === undefined ? undefined : this.#shown(this.#steps);
    return steps && nextStepIn(steps);
  }

  sayUnsent(unsent: boolean): void {
    if (unsent === this.unsent) return;
    this.unsent = unsent;
    this.#box?.report(this, this.#foot);
  }
}

/** An order screen's refusals, the table's or the Counter's, drawn as lines in its dock or its raised
 * menu's foot. */
export const orderRefusals = (host: ReactiveElement, steps?: string): RefusalFoot =>
  new RefusalFoot(
    host,
    ".order-dock, .loading-foot, .loading-screen:has(> .side-by-side), .menu-sheet-footer, .menu-sheet:has(.menu-sheet-footer[hidden]) till-menu-browser",
    { steps, drawsLine: true },
  );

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
