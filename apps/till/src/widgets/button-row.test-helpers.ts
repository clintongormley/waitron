import { expect } from "vitest";

export function expectButtonEdges(button: Element) {
  const row = button.parentElement!;
  const bounds = row.getBoundingClientRect();
  expect(bounds.width).toBeGreaterThan(0);
  expect(row.firstElementChild!.getBoundingClientRect().left).toBeCloseTo(bounds.left, 0);
  expect(row.lastElementChild!.getBoundingClientRect().right).toBeCloseTo(bounds.right, 0);
}
