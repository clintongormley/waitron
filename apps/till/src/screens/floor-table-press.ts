import { css, type ReactiveController, type ReactiveControllerHost } from "lit";
import { Gestures } from "@waitron/ui/src/gestures.js";

const opener = (event: Event) =>
  event
    .composedPath()
    .find(
      (node): node is HTMLElement =>
        node instanceof HTMLElement && node.hasAttribute("data-floor-table"),
    );

export const floorTablePressStyles = css`
  [data-floor-table] {
    -webkit-touch-callout: none;
    user-select: none;
  }
  [data-floor-table][data-held] {
    outline: var(--wt-state-outline);
    outline-offset: -1px;
  }
`;

export class FloorTablePress implements ReactiveController {
  #gestures?: Gestures;
  #press?: { control: HTMLElement; tableId: string; partyId: string | undefined };
  #swallowClick?: HTMLElement;
  #afterShortcut = false;

  constructor(
    private readonly host: HTMLElement & ReactiveControllerHost,
    private readonly partyAt: (id: string) => string | undefined,
    private readonly show: (id: string, restoreFocus: () => void, draft: boolean) => void,
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    this.host.addEventListener("pointerdown", this.#down);
    this.host.addEventListener("click", this.#click, true);
    this.host.addEventListener("keydown", this.#key);
    this.host.addEventListener("contextmenu", this.#contextMenu);
    this.#gestures = new Gestures(this.host, {
      holdStart: () => this.#press?.control.setAttribute("data-held", ""),
      longPress: ({ x, y }) => {
        const press = this.#press;
        this.#cancelClick();
        if (press === undefined) return;
        const { control, tableId, partyId } = press;
        const root = control.getRootNode();
        if (
          root instanceof ShadowRoot &&
          control.dataset["floorTable"] === tableId &&
          this.partyAt(tableId) === partyId &&
          root.elementFromPoint(x, y)?.closest("[data-floor-table]") === control
        )
          this.#open(control);
      },
      pan: this.#cancelClick,
      holdDrag: this.#cancelClick,
      cancel: this.#cancelClick,
    });
  }

  hostDisconnected(): void {
    this.#gestures?.disconnect();
    this.#cancelClick();
    this.#swallowClick = undefined;
    this.host.removeEventListener("pointerdown", this.#down);
    this.host.removeEventListener("click", this.#click, true);
    this.host.removeEventListener("keydown", this.#key);
    this.host.removeEventListener("contextmenu", this.#contextMenu);
  }

  #open(control: HTMLElement): void {
    this.show(
      control.dataset["floorTable"]!,
      () => control.focus({ preventScroll: true }),
      control.hasAttribute("data-floor-draft"),
    );
  }

  readonly #down = (event: PointerEvent): void => {
    this.#afterShortcut = false;
    if (
      this.#gestures?.active ||
      event.button !== 0 ||
      (event.pointerType === "mouse" && event.ctrlKey)
    )
      return;
    this.#swallowClick = undefined;
    const control = opener(event);
    const tableId = control?.dataset["floorTable"];
    this.#press =
      control && tableId !== undefined
        ? { control, tableId, partyId: this.partyAt(tableId) }
        : undefined;
  };

  readonly #cancelClick = (): void => {
    if (this.#press === undefined) return;
    this.#swallowClick = this.#press.control;
    this.#press.control.removeAttribute("data-held");
    this.#press = undefined;
  };

  readonly #click = (event: MouseEvent): void => {
    if (event.detail === 0 || !this.#swallowClick || opener(event) !== this.#swallowClick) return;
    this.#swallowClick = undefined;
    event.stopPropagation();
    event.preventDefault();
  };

  readonly #key = (event: KeyboardEvent): void => {
    const control = opener(event);
    const shortcut = event.key === "F10" && event.shiftKey;
    if (control && event.repeat && (shortcut || event.key === "ContextMenu")) {
      event.preventDefault();
      return;
    }
    this.#afterShortcut = Boolean(control && shortcut);
    if (!control || !shortcut) return;
    event.preventDefault();
    this.#open(control);
  };

  readonly #contextMenu = (event: MouseEvent): void => {
    const control = opener(event);
    if (!control) return;
    event.preventDefault();
    const afterShortcut = this.#afterShortcut;
    this.#afterShortcut = false;
    if (afterShortcut || this.#gestures?.active || (event as PointerEvent).pointerType === "touch")
      return;
    event.stopPropagation();
    this.#open(control);
  };
}
