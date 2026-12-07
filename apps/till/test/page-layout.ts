import { expect, vi } from "vitest";

/** Lays `host` out as index.html lays out the page: the window less its padding, 8 px under 40rem
 * and 24 px above. */
export function asPage(host: HTMLElement, el: HTMLElement): void {
  const padding = innerWidth <= 640 ? "8px" : "24px";
  Object.assign(host.style, { position: "fixed", inset: "0", boxSizing: "border-box", padding });
  host.style.setProperty("--wt-page-padding", padding);
  el.style.display = "block";
  el.style.height = "100%";
}

/** `bar`'s box runs from the window's top and, unless `sides` is false, reaches both its sides. */
export async function expectAtEdges(bar: Element, name: string, sides = true): Promise<void> {
  await vi.waitFor(() => {
    const box = bar.getBoundingClientRect();
    expect(box.width, `${name} is drawn`).toBeGreaterThan(0);
    expect(Math.abs(box.top), `${name}'s top`).toBeLessThanOrEqual(0.5);
    if (!sides) return;
    expect(Math.abs(box.left), `${name}'s start`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(box.right - innerWidth), `${name}'s end`).toBeLessThanOrEqual(0.5);
  });
}
