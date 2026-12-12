import { drawnElements } from "../tabbable.js";

const watched = new WeakMap<HTMLElement, ResizeObserver>();

/** Marks a sheet's rows, the element listening for `slotchange`, `data-ends-in-line` where the last
 * thing drawn in them ends in a line of its own with nothing under it: a row's divider, not a box's
 * bottom edge. `menuSheetRowsStyles` then covers it, so a row needs no knowledge of where it is.
 * Told by what is drawn, as a row can be in a group or a component of the page's own, and measured
 * only on `slotchange` and when the rows or an element slotted in them change size. */
export function watchLastLine({ currentTarget }: Event): void {
  const rows = currentTarget as HTMLElement;
  watched.get(rows)?.disconnect();
  const slotted = rows.querySelector("slot")!.assignedElements({ flatten: true });
  const observer = new ResizeObserver(() => {
    const end = Math.max(...slotted.map((each) => drawnBottom(each)));
    rows.toggleAttribute(
      "data-ends-in-line",
      [...drawnElements(rows, undefined, true)].some(
        (each) => Math.abs(drawnBottom(each) - end) < 0.5 && onlyBottomLine(each),
      ),
    );
  });
  watched.set(rows, observer);
  for (const each of [rows, ...slotted]) observer.observe(each);
}

function drawnBottom(element: Element): number {
  const box = element.getBoundingClientRect();
  return box.height === 0 ? -Infinity : box.bottom;
}

function onlyBottomLine(element: Element): boolean {
  const style = getComputedStyle(element);
  const width = (side: "Top" | "Left" | "Bottom") => parseFloat(style[`border${side}Width`]);
  return width("Bottom") > 0 && width("Left") === 0 && width("Top") === 0;
}
