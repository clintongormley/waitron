const pressKeys = new Set([" ", "Enter"]);

/** A control that has just moved under the finger ignores a press that begins within this time. */
export const MOVED_PRESS_GUARD_MS = 800;

// Replacing footer actions needs only a repeat-tap delay. Moving cards need time to be found again.
export const FOOT_PRESS_GUARD_MS = 400;

/**
 * Keeps a busy control's presses from reaching the page. A click is held while `busy(event)` holds,
 * and a pointer's click is held when the pointer press on the host began while it held: every
 * pointer click follows a pointerdown on the host, and a pointer's click has a `detail` of 1 or
 * more, while Enter, Space and a click from code have 0. A button activates on Space's release,
 * so a Space or Enter press begun while busy has its keydowns cancelled, its repeats included,
 * and sends no click. Listens on `host` while capturing, so its own listeners on the host run
 * later.
 */
export function holdPressesWhileBusy(host: HTMLElement, busy: (event: Event) => boolean): void {
  let pointerBegunBusy = false;
  let keyBegunBusy = false;
  const capture = { capture: true };
  host.addEventListener("pointerdown", (event) => (pointerBegunBusy = busy(event)), capture);
  host.addEventListener(
    "keydown",
    (event) => {
      if (!pressKeys.has(event.key)) return;
      if (!event.repeat) keyBegunBusy = busy(event);
      if (keyBegunBusy) event.preventDefault();
    },
    capture,
  );
  host.addEventListener(
    "click",
    (event) => {
      if (!busy(event) && !(pointerBegunBusy && event.detail > 0)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    capture,
  );
}
