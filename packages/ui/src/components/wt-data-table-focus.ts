export function revealFocusedTableControl(
  control: Element,
  path: EventTarget[],
  root: HTMLElement | DocumentFragment,
): void {
  const cell = path.find((node) => node instanceof HTMLTableCellElement);
  if (!cell || cell.getRootNode() !== root || cell.dataset.pinned === "end") return;
  const start = cell.parentElement?.querySelector(':scope > [data-pinned="start"]:not([colspan])');
  const end = cell.parentElement?.querySelector(':scope > [data-pinned="end"]:last-child');
  const scroll = cell.closest<HTMLElement>(".scroll");
  if ((!start && !end) || start === cell || !scroll) return;

  const target = control.classList.contains("row-activate") ? cell : control;
  const focused = target.getBoundingClientRect();
  const rtl = getComputedStyle(scroll).direction === "rtl";
  const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(control);
  const ring =
    outlineStyle === "none" ? 0 : Math.max(0, parseFloat(outlineWidth) + parseFloat(outlineOffset));
  if (start) {
    const edge = start.getBoundingClientRect();
    const overlap = (rtl ? focused.right - edge.left : edge.right - focused.left) + ring;
    if (overlap > 0) {
      scroll.scrollLeft += (rtl ? 1 : -1) * Math.ceil(overlap);
      return;
    }
  }
  if (!end) return;
  const edge = end.getBoundingClientRect();
  const viewport = scroll.getBoundingClientRect();
  const overlap = (rtl ? edge.right - focused.left : focused.right - edge.left) + ring;
  if (overlap <= 0) return;

  // A control wider than the space beside the pinned column must keep its start visible.
  const room = (rtl ? viewport.right - focused.right : focused.left - viewport.left) - ring;
  const distance = Math.min(Math.ceil(overlap), Math.max(0, Math.floor(room)));
  scroll.scrollLeft += rtl ? -distance : distance;
}
