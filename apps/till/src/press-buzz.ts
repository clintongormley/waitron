import { pressBuzzOn } from "./press-buzz-choice.js";

const BUZZ_MS = 15;
const QUIET = ':disabled, [aria-disabled="true"]';
const ON_CLICK = "[data-buzz-on-click]";

export interface Vibrator {
  vibrate?: (pattern: number) => boolean;
  maxTouchPoints?: number;
}

export function canPressBuzz(nav: Vibrator = navigator): boolean {
  return typeof nav.vibrate === "function" && (nav.maxTouchPoints ?? 0) > 0;
}

export function pressBuzz(nav: Vibrator = navigator, isOn: () => boolean = pressBuzzOn): void {
  if (isOn() && canPressBuzz(nav)) nav.vibrate!(BUZZ_MS);
}

/** Buzzes as a finger lands on an enabled button. One inside `data-buzz-on-click` buzzes instead
 * for a pointer's click, unless a handler calls `preventDefault` on it. The same marker makes
 * `installCancelledTap` click such a button for a short, small press the browser cancels as a
 * scroll. */
export function installPressBuzz(
  root: EventTarget,
  nav: Vibrator = navigator,
  isOn: () => boolean = pressBuzzOn,
): () => void {
  const pressed = (event: Event, onClick: boolean): boolean => {
    const path = event.composedPath();
    const button = path.find((node) => node instanceof HTMLButtonElement);
    if (!button || button.matches(QUIET)) return false;
    const marked = path.some((node) => node instanceof Element && node.matches(ON_CLICK));
    return marked === onClick;
  };
  const onDown = (event: Event): void => {
    if (pressed(event, false)) pressBuzz(nav, isOn);
  };
  const onClick = (event: Event): void => {
    if ((event as MouseEvent).detail === 0 || !pressed(event, true)) return;
    // The number pad stops its clicks from bubbling, so a timer waits for the handlers.
    setTimeout(() => {
      if (!event.defaultPrevented) pressBuzz(nav, isOn);
    });
  };
  root.addEventListener("pointerdown", onDown, { capture: true });
  root.addEventListener("click", onClick, { capture: true });
  return () => {
    root.removeEventListener("pointerdown", onDown, { capture: true });
    root.removeEventListener("click", onClick, { capture: true });
  };
}
