const pressKeys = new Set([" ", "Enter"]);

/**
 * Keeps a busy control's presses from reaching the page: a click while `busy()` holds, and the
 * click that ends a press begun while it held, even once it no longer does. A button activates on
 * Space's release, so the keydowns of a Space or Enter press begun while busy are cancelled, its
 * repeats included. Listens on `host` while capturing, so its own listeners on the host run later.
 */
export function holdPressesWhileBusy(host: HTMLElement, busy: () => boolean): void {
  let begunBusy = false;
  const options = { capture: true };
  // Later, so the click that ends the press still sees it.
  const forget = () => setTimeout(() => (begunBusy = false));
  host.addEventListener("pointerdown", () => (begunBusy = busy()), options);
  host.addEventListener("pointerup", forget, options);
  host.addEventListener("pointercancel", forget, options);
  host.addEventListener(
    "keydown",
    (event) => {
      if (!pressKeys.has(event.key)) return;
      if (!event.repeat) begunBusy = busy();
      if (begunBusy) event.preventDefault();
    },
    options,
  );
  host.addEventListener(
    "keyup",
    (event) => {
      if (pressKeys.has(event.key)) forget();
    },
    options,
  );
  host.addEventListener(
    "click",
    (event) => {
      if (!busy() && !begunBusy) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    options,
  );
}
