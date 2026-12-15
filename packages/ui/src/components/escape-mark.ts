import { belongsToComposition } from "@waitron/ui-core/submit-on-enter";
import { dialogSheet } from "./dialog-slide-away.js";
import type { WtDialog } from "./wt-dialog.js";

/** Whether Escape asked for a window's close and the person has pressed nothing since: the close it
 * leads to may land after the page's own questions, or its history moving back. */
export class EscapeMark {
  #on = false;

  readonly #forget = (event: Event): void => {
    if (!(event instanceof KeyboardEvent && event.key === "Escape")) this.set(false);
  };

  get on(): boolean {
    return this.#on;
  }

  set(on: boolean): void {
    this.#on = on;
    for (const type of ["pointerdown", "keydown"])
      if (on) document.addEventListener(type, this.#forget, true);
      else document.removeEventListener(type, this.#forget, true);
  }
}

export function answerCancel(host: WtDialog, dialog: HTMLDialogElement, event: Event): void {
  const slides = dialogSheet(host, dialog) !== dialog;
  if (!host.dismissible || host.beforeClose || slides) event.preventDefault();
  if (host.dismissible && (host.beforeClose || slides)) void host.requestClose("escape");
}

export function answerKeydown(
  host: WtDialog,
  dialog: () => HTMLDialogElement,
  event: KeyboardEvent,
): void {
  if (
    !host.beforeClose ||
    event.key !== "Escape" ||
    event.defaultPrevented ||
    belongsToComposition(event)
  )
    return;
  if (event.composedPath().find((node) => node instanceof HTMLDialogElement) !== dialog()) return;
  event.preventDefault();
  event.stopPropagation();
  void host.requestClose("escape");
}
