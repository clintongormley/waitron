import type { SizeLimit } from "./profile.js";

export type SizeRange = readonly [first: number, last: number];

export function sizeRows(
  columns: readonly (readonly SizeLimit[])[],
  open: readonly SizeRange[] = [],
): SizeRange[] {
  const count = columns[0]?.length ?? 0;
  const rows: SizeRange[] = [];
  const expanded = new Map(open);
  for (let first = 1; first <= count;) {
    let last = Math.min(count, expanded.get(first) ?? first);
    if (!expanded.has(first)) {
      // A number is a separate allowance for each size, never a shared total.
      while (
        last < count &&
        !expanded.has(last + 1) &&
        columns.every((column) => {
          const limit = column[first - 1];
          return (limit === null || limit === 0) && column[last] === limit;
        })
      )
        last++;
    }
    rows.push([first, last]);
    first = last + 1;
  }
  return rows;
}

export function resizeLimits(limits: readonly SizeLimit[], largest: number): SizeLimit[] {
  const result = limits.slice(0, largest);
  while (result.length < largest) result.push(result.at(-1) === 0 ? 0 : null);
  return result;
}
