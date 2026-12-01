import type { Place } from "./draft-place.js";
import type { OrderLine } from "./working-order.js";

/** What `WorkingOrderStore.restoreLines` puts back; taken by `snapshotForUndo`. */
export type LinesSnapshot = readonly {
  readonly line: OrderLine;
  readonly place: Place | undefined;
  readonly family: readonly OrderLine[] | undefined;
}[];

type SplitFamilies = WeakMap<OrderLine, readonly OrderLine[]>;

export function snapshotLines(lines: readonly OrderLine[], families: SplitFamilies): LinesSnapshot {
  return lines.map((line) => ({
    line,
    place: line.place === undefined ? undefined : { ...line.place },
    family: families.get(line),
  }));
}

/** Puts back the line objects, their places and their split families as the snapshot holds them,
 * so a removed line returns under its old draft line id. */
export function putBackLines(
  lines: OrderLine[],
  families: SplitFamilies,
  snapshot: LinesSnapshot,
): void {
  lines.length = 0;
  for (const { line, place, family } of snapshot) {
    lines.push(line);
    if (place === undefined) delete line.place;
    else line.place = { ...place };
    if (family === undefined) families.delete(line);
    else families.set(line, family);
  }
}
