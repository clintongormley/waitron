const WHEEL_DOUBLING = 100;
const WHEEL_LINE_PX = 16;

/** A wheel's delta in px; `page` is the host's size along the delta's axis. */
const wheelPx = (delta: number, mode: number, page: number): number =>
  mode === WheelEvent.DOM_DELTA_LINE
    ? delta * WHEEL_LINE_PX
    : mode === WheelEvent.DOM_DELTA_PAGE
      ? delta * page
      : delta;

/** How a wheel over `host` moves its view, as the scale ratio, the point to scale about (host px)
 * and the px to move by: Ctrl zooms, and otherwise a zoomed view or a sideways wheel pans. Null when
 * the wheel is left to scroll the page. */
export function wheelMove(
  e: WheelEvent,
  host: HTMLElement,
  zoomed: boolean,
): [ratio: number, x: number, y: number, dx: number, dy: number] | null {
  if (!e.ctrlKey && !zoomed && Math.abs(e.deltaY) >= Math.abs(e.deltaX)) return null;
  const deltaX = wheelPx(e.deltaX, e.deltaMode, host.clientWidth);
  const deltaY = wheelPx(e.deltaY, e.deltaMode, host.clientHeight);
  if (!e.ctrlKey) return [1, 0, 0, -deltaX, -deltaY];
  const box = host.getBoundingClientRect();
  return [2 ** (-deltaY / WHEEL_DOUBLING), e.clientX - box.left, e.clientY - box.top, 0, 0];
}
