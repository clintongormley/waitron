import { SLOP_PX, TOUCH_DRAG_MS } from "@waitron/ui";
import { pointerElementsAt } from "@waitron/ui/src/reorder-table.js";

const MARKED = "[data-buzz-on-click]";
const LATE_CLICK_MS = 300;

const rescued = new WeakSet<Event>();

/** Whether `event` is the click `installCancelledTap` sent for a press the browser cancelled. */
export function isRescuedClick(event: Event): boolean {
  return rescued.has(event);
}

interface Press {
  pointerId: number;
  x: number;
  y: number;
  at: number;
  button: HTMLButtonElement;
  cancelled: boolean;
}

function liftedOver(button: HTMLButtonElement, x: number, y: number): boolean {
  const box = button.getBoundingClientRect();
  if (x < box.left || x >= box.right || y < box.top || y >= box.bottom) return false;
  const path = pointerElementsAt(x, y);
  if (path.includes(button)) return true;
  // A label of bare text is hit as the button's host; another element of the host's shadow root
  // over the button is not the button.
  const root = button.getRootNode();
  return root instanceof ShadowRoot && path[0] === root.host;
}

/** Whether `event` could be the browser's own click for a touch on `button`: not ours, not from the
 * keyboard (which clicks with `detail` 0). */
function couldBeTouchClick(event: MouseEvent, button: HTMLButtonElement): boolean {
  return !rescued.has(event) && event.detail !== 0 && event.composedPath().includes(button);
}

/** A short touch on a button inside `data-buzz-on-click` that the browser cancels as the start of
 * a scroll, and that sends no click, still clicks the button when it was short and small: one
 * finger, lifted within `TOUCH_DRAG_MS`, under 2 × `SLOP_PX` from where it landed, over the same
 * button. */
export function installCancelledTap(root: Document): () => void {
  let press: Press | undefined;
  let late: { button: HTMLButtonElement; until: number } | undefined;

  const onDown = (event: PointerEvent): void => {
    press = undefined;
    late = undefined;
    if (event.pointerType !== "touch" || !event.isPrimary) return;
    const path = event.composedPath();
    const button = path.find((node) => node instanceof HTMLButtonElement);
    if (!button || !path.some((node) => node instanceof Element && node.matches(MARKED))) return;
    const { pointerId, clientX: x, clientY: y, timeStamp: at } = event;
    press = { pointerId, x, y, at, button, cancelled: false };
  };
  const onCancel = (event: PointerEvent): void => {
    if (press?.pointerId === event.pointerId) press.cancelled = true;
  };
  const onTouchEnd = (event: TouchEvent): void => {
    const kept = press;
    press = undefined;
    const lift = event.changedTouches[0];
    if (!kept?.cancelled || event.touches.length > 0 || event.changedTouches.length !== 1) return;
    if (event.timeStamp - kept.at >= TOUCH_DRAG_MS) return;
    const { clientX: x, clientY: y } = lift!;
    if (Math.hypot(x - kept.x, y - kept.y) >= 2 * SLOP_PX) return;
    const { button } = kept;
    if (button.matches(":disabled") || !liftedOver(button, x, y)) return;
    const click = new MouseEvent("click", {
      bubbles: true,
      composed: true,
      cancelable: true,
      detail: 1,
      clientX: x,
      clientY: y,
      view: window,
    });
    rescued.add(click);
    late = { button, until: click.timeStamp + LATE_CLICK_MS };
    button.dispatchEvent(click);
  };
  // The browser may click for a cancelled touch after all: before the finger lifts, its click
  // replaces ours; within `LATE_CLICK_MS` after ours, its click is dropped.
  const onClick = (event: MouseEvent): void => {
    if (press && couldBeTouchClick(event, press.button)) press = undefined;
    if (!late || event.timeStamp > late.until || !couldBeTouchClick(event, late.button)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const forget = (): void => {
    press = undefined;
  };
  const listeners = [
    ["pointerdown", onDown],
    ["pointercancel", onCancel],
    ["touchend", onTouchEnd],
    ["touchcancel", forget],
    ["click", onClick],
  ] as const;
  for (const [type, listener] of listeners)
    root.addEventListener(type, listener as EventListener, {
      capture: true,
      passive: type !== "click",
    });
  return () => {
    for (const [type, listener] of listeners)
      root.removeEventListener(type, listener as EventListener, { capture: true });
  };
}
