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
