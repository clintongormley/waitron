import type { LitElement, ReactiveController, ReactiveControllerHost } from "lit";
import type { WtPriceInput } from "@waitron/ui";
import { MediaQueryController } from "@waitron/ui";
import { PHONE_WIDTH } from "./chooser-styles.js";

/** When a keypad takes compact keys by screen size: a screen too short for full-size keys to end
 * above the foot, which covers a phone held sideways. */
export const COMPACT_KEYS = "(max-height: 759.98px)";

/** Follows {@link COMPACT_KEYS}, or a phone's width, for `host`, which re-renders when the answer
 * changes: for a window whose keypad sits under its other fields. */
function compactKeysOrPhone(host: ReactiveControllerHost): MediaQueryController {
  return new MediaQueryController(host, `${COMPACT_KEYS}, ${PHONE_WIDTH}`);
}

/** Follows {@link COMPACT_KEYS} for `host`, which re-renders when the answer changes. */
export function compactKeys(host: ReactiveControllerHost): MediaQueryController {
  return new MediaQueryController(host, COMPACT_KEYS);
}

/**
 * A dialog's keypad, fitted to the screen: compact keys on a phone or a short screen
 * ({@link compactKeysOrPhone}), and otherwise as soon as the dialog's body has to scroll to show
 * everything in it, measured from what it holds rather than from a screen size it happens to fit.
 * A dialog can reserve the typing error’s height under the amount so a half-typed value does not
 * move the keys. When the body still scrolls by more than its padding under the keys, it gives up
 * that room, then takes tighter spacing (`tight`), which a short screen has from the start. While
 * it scrolls by more than all its padding, it then takes the tightest (`tightest`), and then a list
 * of refund ways scrolls (in Bills, elsewhere only with earlier refunds, and only where one and a
 * half choices show), moving to the chosen way only when that way or the list's room changes. When
 * it still scrolls, it is scrolled so the keypad's last row ends above the buttons, with as much of
 * the body's padding under it as is left over its heading but never less than a quarter of it,
 * whenever its contents change size or, while that list scrolls, at every redraw. No step goes back
 * while the window keeps its size, nor does the height of what holds the keypad, so a field that
 * goes moves no key; a resized window measures again from full-size keys. In a dialog, choosing
 * from a dropdown or focusing the amount scrolls to the keys again. A form sheet keeps the first
 * rows in view on opening, unless only the space around them is hidden by scrolling to the keys,
 * and scrolls to the keys when the amount or keypad takes focus.
 */
export class DialogKeysFit implements ReactiveController {
  readonly #host: LitElement;
  readonly #typingError: () => string | null;
  readonly #sheet: string;
  readonly #screen: MediaQueryController;
  readonly #short: MediaQueryController;
  /** What the window has given up to fit: 1 full-size keys, 2 the typing error's room, 3 and 4
   * spacing. */
  #given = 0;
  /** The element whose height is held, so content leaving it moves no key. */
  #held: HTMLElement | null = null;
  /** The least space left under the keys while `#held` is set. */
  #gap = Infinity;
  /** The way the scrolling list last moved to, and the list's room then. */
  #listed: { chosen: Element | undefined; room: string } | null = null;
  #dialog: LitElement | null = null;
  #scroller: HTMLElement | null = null;
  /** The dialog's children being watched: what the host draws in it can change. */
  readonly #contents = new Set<Element>();
  #frame = 0;
  /** Each error's room, by its text, measured in `#roomsField` at `#roomsWidth`. */
  readonly #rooms = new Map<string, number>();
  #roomsField: WtPriceInput | null = null;
  #roomsWidth = 0;
  readonly #scheduleFit = () => {
    // In the next frame: a step redrawn inside this observation is a ResizeObserver loop.
    cancelAnimationFrame(this.#frame);
    this.#frame = requestAnimationFrame(() => this.#fit());
  };
  readonly #observer = new ResizeObserver(this.#scheduleFit);
  readonly #onFocus = ({ target }: Event) => {
    if (this.#dialog?.localName === "wt-step-sheet" || target === this.#amount())
      this.#scheduleFit();
  };
  readonly #onChange = ({ target }: Event) => {
    if ((target as Element).localName === "wt-combobox") this.#scheduleFit();
  };
  readonly #windowResized = () => {
    this.#release();
    if (this.#given === 0) return;
    this.#given = 0;
    this.#host.requestUpdate();
  };

  /** `typingError` returns the error to make room for, or null to let errors take their own space.
   * `sheet` selects the dialog, for a host that draws others too. */
  constructor(
    host: LitElement,
    typingError: () => string | null,
    sheet = "wt-dialog, wt-step-sheet",
  ) {
    this.#host = host;
    this.#sheet = sheet;
    this.#typingError = typingError;
    this.#screen = compactKeysOrPhone(host);
    this.#short = compactKeys(host);
    host.addController(this);
  }

  get #step(): number {
    return Math.max(this.#given, this.#short.matches ? 3 : this.#screen.matches ? 1 : 0);
  }

  get compactKeys(): boolean {
    return this.#step > 0;
  }

  /** Whether the window draws tighter spacing: `bill-refund-compact.ts`. */
  get tight(): boolean {
    return this.#step > 2;
  }

  get tightest(): boolean {
    return this.#step > 3;
  }

  hostConnected(): void {
    window.addEventListener("resize", this.#windowResized);
    this.#host.renderRoot.addEventListener("focusin", this.#onFocus);
    // Capturing: a form's fields stop their change events at themselves.
    this.#host.renderRoot.addEventListener("wt-change", this.#onChange, true);
  }

  hostDisconnected(): void {
    window.removeEventListener("resize", this.#windowResized);
    this.#host.renderRoot.removeEventListener("focusin", this.#onFocus);
    this.#host.renderRoot.removeEventListener("wt-change", this.#onChange, true);
    this.#watch(null);
  }

  hostUpdated(): void {
    this.#watch(this.#host.renderRoot.querySelector<LitElement>(this.#sheet));
    if (this.#pad() === null) this.#release();
    if (this.#scroller !== null) this.#watchContents();
    if (this.#dialog?.querySelector("[data-scroll-refunds]")) this.#scheduleFit();
    void this.#amount()?.updateComplete.then(() => this.#keepErrorRoom());
  }

  #watch(dialog: LitElement | null): void {
    if (dialog === this.#dialog) return;
    this.#observer.disconnect();
    cancelAnimationFrame(this.#frame);
    this.#dialog = dialog;
    this.#release();
    this.#scroller = null;
    this.#contents.clear();
    if (dialog === null) {
      this.#given = 0;
      return;
    }
    void dialog.updateComplete.then(() => {
      if (dialog !== this.#dialog) return;
      this.#scroller = dialog.shadowRoot!.querySelector<HTMLElement>("[part=body], [part=rows]")!;
      this.#observer.observe(this.#scroller);
      this.#watchContents();
    });
  }

  #watchContents(): void {
    const children = new Set(this.#dialog!.children);
    for (const content of this.#contents) {
      if (children.has(content)) continue;
      this.#observer.unobserve(content);
      this.#contents.delete(content);
    }
    for (const content of children) {
      if (this.#contents.has(content)) continue;
      this.#observer.observe(content);
      this.#contents.add(content);
    }
  }

  #fit(): void {
    // The field's width, and so where its error wraps, can change with the window.
    this.#keepErrorRoom();
    const scroller = this.#scroller;
    if (scroller === null) return;
    const pad = this.#pad();
    const style = getComputedStyle(scroller);
    const padding = [style.paddingBlockStart, style.paddingBlockEnd].map(parseFloat);
    let overflow = scroller.scrollHeight - scroller.clientHeight;
    const step = this.#step;
    const spare = step === 0 ? 0 : step < 3 ? padding[1]! : padding[0]! + padding[1]!;
    if (step < 4 && overflow > spare) {
      this.#given = step + 1;
      this.#release();
      this.#host.requestUpdate();
      this.#scheduleFit();
      return;
    }
    if (pad === null) return;
    const ways = this.#dialog?.querySelector<HTMLElement>(
      ":is([data-how],p[data-way]):is(:has([data-refunded]),[data-tip] *)",
    );
    if (ways && overflow > spare) {
      // Share the spare padding with the keys. A strip showing only one choice hides the others.
      const room = ways.offsetHeight - overflow + Math.floor(spare * 0.75);
      const tap = parseFloat(getComputedStyle(ways).getPropertyValue("--wt-tap-min"));
      if (room >= 1.5 * tap) {
        ways.toggleAttribute("data-scroll-refunds", true);
        ways.style.setProperty("--refund-room", room + "px");
        overflow = scroller.scrollHeight - scroller.clientHeight;
      }
    }
    if (ways?.hasAttribute("data-scroll-refunds")) {
      const view = ways.getBoundingClientRect();
      const chosen = [...ways.querySelectorAll("wt-choice-tile")].find((tile) => tile.selected);
      const room = ways.style.getPropertyValue("--refund-room");
      // Otherwise the list stays where staff scrolled it.
      const moves = chosen !== this.#listed?.chosen || room !== this.#listed?.room;
      this.#listed = { chosen, room };
      for (const part of moves ? [chosen?.nextElementSibling, chosen] : []) {
        if (!part) continue;
        const { top, bottom } = part.getBoundingClientRect();
        ways.scrollTop += Math.max(0, bottom - view.bottom) + Math.min(0, top - view.top);
      }
    }
    if (
      overflow > padding[0]! + padding[1]! &&
      this.#dialog?.localName === "wt-step-sheet" &&
      !pad.matches(":focus-within") &&
      !this.#amount()?.matches(":focus-within")
    )
      return;
    const shared = Math.min(padding[1]!, (padding[0]! + padding[1]! - overflow) / 2);
    if (overflow > 0) this.#gap = Math.min(this.#gap, Math.max(padding[1]! / 4, shared));
    const gap = overflow > 0 ? this.#gap : padding[1]!;
    this.#held = pad.parentElement!;
    this.#held.style.minBlockSize = `${this.#held.offsetHeight - overflow + padding[1]! - gap}px`;
    const below =
      pad.getBoundingClientRect().bottom + gap - scroller.getBoundingClientRect().bottom;
    if (below !== 0) scroller.scrollTop += below;
  }

  #release(): void {
    const ways = this.#dialog?.querySelector<HTMLElement>("[data-scroll-refunds]");
    ways?.removeAttribute("data-scroll-refunds");
    ways?.style.removeProperty("--refund-room");
    this.#listed = null;
    this.#held?.style.removeProperty("min-block-size");
    this.#held = null;
    this.#gap = Infinity;
  }

  #pad(): HTMLElement | null {
    return this.#host.renderRoot.querySelector("till-numeric-pad");
  }

  #amount(): WtPriceInput | null {
    return this.#host.renderRoot.querySelector<WtPriceInput>("wt-price-input[data-typed-amount]");
  }

  /** Under the amount, what of the typing error's room the error it shows leaves. */
  #keepErrorRoom(): void {
    const amount = this.#amount();
    if (amount === null) return;
    const typing = this.#step < 2 ? this.#typingError() : null;
    if (typing === null) {
      amount.style.removeProperty("margin-block-end");
      return;
    }
    if (amount.error === typing) {
      amount.style.marginBlockEnd = "0px";
      return;
    }
    const width = amount.getBoundingClientRect().width;
    if (amount !== this.#roomsField || width !== this.#roomsWidth) {
      this.#rooms.clear();
      this.#roomsField = amount;
      this.#roomsWidth = width;
    }
    const shown = amount.error === "" ? 0 : this.#room(amount, amount.error);
    amount.style.marginBlockEnd = `${Math.max(0, this.#room(amount, typing) - shown)}px`;
  }

  #room(field: WtPriceInput, text: string): number {
    let room = this.#rooms.get(text);
    if (room === undefined) {
      room = errorRoom(field, text);
      this.#rooms.set(text, room);
    }
    return room;
  }
}

/** The height `text` adds to `field` as its error, drawn in the field under its own error rule. */
function errorRoom(field: WtPriceInput, text: string): number {
  const probe = document.createElement("p");
  probe.className = "error";
  probe.setAttribute("part", "error");
  probe.textContent = text;
  const without = field.getBoundingClientRect().height;
  field.shadowRoot!.append(probe);
  const room = field.getBoundingClientRect().height - without;
  probe.remove();
  return room;
}

/**
 * A full-screen panel's keypad and figures, fitted above the foot one step a frame: while what must
 * fit ends under the foot, full-size keys turn compact, then compact keys take the tighter
 * figures (`crowded`), and then, where a screen draws it, the tightest (`tight`). What must fit is everything in the panel's body, its padding included, or,
 * where `keys` names an element, that element's content box, so its own padding may end under the
 * foot. It measures only when the panel, its body or its content changes size. Neither step goes
 * back while the screen keeps its size, so a notice clearing never resizes the keys under a finger;
 * a new screen size, such as the phone turning, takes the steps again from the start, as does the
 * panel leaving `panel`'s selector or the host being put back in the page.
 * A panel with no keypad, such as a guest's share, draws the steps in its own styles. Where the
 * screen's height has not already set the first, the first must change the size of the body or the
 * content, or the second waits until something else does.
 */
export class PanelKeysFit implements ReactiveController {
  readonly #host: LitElement;
  readonly #screen: MediaQueryController;
  #compact = false;
  #crowded = false;
  #tight = false;
  #panel: HTMLElement | null = null;
  #frame = 0;
  readonly #observer = new ResizeObserver((entries) => this.#resized(entries));
  readonly #panelSelector: string;
  readonly #contentSelector: string;
  readonly #keysSelector: string | undefined;

  /** `panel` selects the `wt-full-screen-panel` to fit while it is shown, `content` what it holds,
   * and `keys`, if given, the element in it that must end above the foot. */
  constructor(
    host: LitElement,
    screen: MediaQueryController,
    { panel, content, keys }: { panel: string; content: string; keys?: string },
  ) {
    this.#host = host;
    this.#screen = screen;
    this.#panelSelector = panel;
    this.#contentSelector = content;
    this.#keysSelector = keys;
    host.addController(this);
  }

  get compactKeys(): boolean {
    return this.#screen.matches || this.#compact;
  }

  get crowded(): boolean {
    return this.#crowded;
  }

  get tight(): boolean {
    return this.#tight;
  }

  hostConnected(): void {
    this.hostUpdated();
  }

  hostDisconnected(): void {
    this.#watch(null);
  }

  hostUpdated(): void {
    this.#watch(this.#host.renderRoot.querySelector<HTMLElement>(this.#panelSelector));
  }

  #watch(panel: HTMLElement | null): void {
    if (panel === this.#panel) return;
    this.#observer.disconnect();
    cancelAnimationFrame(this.#frame);
    this.#panel = panel;
    this.#compact = false;
    this.#crowded = false;
    this.#tight = false;
    if (panel === null) return;
    void (panel as LitElement).updateComplete.then(() => {
      if (panel !== this.#panel) return;
      this.#observer.observe(panel);
      this.#observer.observe(panel.shadowRoot!.querySelector("[part=body]")!);
      this.#observer.observe(panel.querySelector(this.#contentSelector)!);
    });
  }

  #resized(entries: ResizeObserverEntry[]): void {
    // The panel fills the screen, so its own size changes only with the screen's.
    if (entries.some(({ target }) => target === this.#panel)) {
      this.#compact = false;
      this.#crowded = false;
      this.#tight = false;
      this.#host.requestUpdate();
    }
    // In the next frame: a step redrawn inside this observation is a ResizeObserver loop.
    cancelAnimationFrame(this.#frame);
    this.#frame = requestAnimationFrame(() => this.#fit());
  }

  #fit(): void {
    if (this.#panel === null) return;
    const body = this.#panel.shadowRoot!.querySelector("[part=body]")!;
    if (!this.#overflows(body)) return;
    if (!this.compactKeys) this.#compact = true;
    else if (!this.#crowded) this.#crowded = true;
    else if (!this.#tight) this.#tight = true;
    else return;
    this.#host.requestUpdate();
  }

  /** Whether what must fit ends under the body's visible bottom when the body is scrolled to its top. */
  #overflows(body: Element): boolean {
    if (this.#keysSelector === undefined) return body.scrollHeight > body.clientHeight;
    const keys = this.#panel!.querySelector(this.#keysSelector);
    if (keys === null) return false;
    const { paddingBlockEnd, borderBlockEndWidth } = getComputedStyle(keys);
    const contentEnd =
      keys.getBoundingClientRect().bottom -
      parseFloat(paddingBlockEnd) -
      parseFloat(borderBlockEndWidth);
    const bodyTop = body.getBoundingClientRect().top + body.clientTop - body.scrollTop;
    return contentEnd - bodyTop > body.clientHeight;
  }
}
