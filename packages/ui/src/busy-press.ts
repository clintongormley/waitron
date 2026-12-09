const pressKeys = new Set([" ", "Enter"]);

/**
 * Keeps a busy control's presses from reaching the page: a click while `busy()` holds, and the
 * click that ends a press begun while it held, even once it no longer does. A button activates on
 * Space's release, so the keydowns of a Space or Enter press begun while busy are cancelled, its
 * repeats included. Listens on `host` while capturing, so its own listeners on the host run later.
 */
export function holdPressesWhileBusy(host: HTMLElement, busy: () => boolean): void {
  let held = false;
  const capture = { capture: true };
  // A pointer press released away from the host clicks the nearest element holding both ends,
  // not the host; a held key press sends no click at all, as its keydowns were cancelled.
  const clicksElsewhere = (event: Event) => {
    if (!event.composedPath().includes(host)) release();
  };
  const keyEnds = (event: KeyboardEvent) => {
    if (pressKeys.has(event.key)) release();
  };
  const hold = () => {
    if (held) return;
    held = true;
    window.addEventListener("click", clicksElsewhere, capture);
    window.addEventListener("keyup", keyEnds, capture);
  };
  const release = () => {
    if (!held) return;
    held = false;
    window.removeEventListener("click", clicksElsewhere, capture);
    window.removeEventListener("keyup", keyEnds, capture);
  };
  const begin = () => (busy() ? hold() : release());
  host.addEventListener("pointerdown", begin, capture);
  host.addEventListener("pointercancel", release, capture);
  host.addEventListener(
    "keydown",
    (event) => {
      if (!pressKeys.has(event.key)) return;
      if (!event.repeat) begin();
      if (held) event.preventDefault();
    },
    capture,
  );
  host.addEventListener(
    "click",
    (event) => {
      if (!busy() && !held) return;
      release();
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    capture,
  );
}
