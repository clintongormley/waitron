import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountHandheldFloor } from "./test-helpers.js";
import "./till-shell.js";
import "../screens/till-floor-screen.js";
import type { TillShell } from "./till-shell.js";

const tables = [
  { tableId: "t1", name: "T1", unsent: true, current: false, held: false },
  { tableId: "t2", name: "T2", unsent: false, current: false, held: true },
];
const shortcutsOf = (el: TillShell) => [
  ...el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[data-bar-table]"),
];

afterEach(cleanupWidgets);

function expectUnclippedOutline(button: HTMLElement, horizontalRounding = 0.5): void {
  const style = getComputedStyle(button);
  expect(button.matches(":focus-visible")).toBe(true);
  expect(style.outlineStyle).not.toBe("none");
  expect(parseFloat(style.outlineWidth)).toBeGreaterThan(0);
  const extent = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
  const box = button.getBoundingClientRect();
  let ancestor: HTMLElement | null = button;
  while (ancestor) {
    const parent: HTMLElement | null =
      ancestor.parentElement ??
      ((ancestor.getRootNode() as ShadowRoot).host as HTMLElement | undefined) ??
      null;
    ancestor = parent;
    if (!parent) break;
    const clip = getComputedStyle(parent);
    const bounds = parent.getBoundingClientRect();
    const label = `${parent.tagName}.${parent.className}`;
    if (clip.overflowX !== "visible") {
      expect(box.left - extent, `${label} left`).toBeGreaterThanOrEqual(
        bounds.left + parent.clientLeft - horizontalRounding,
      );
      expect(box.right + extent, `${label} right`).toBeLessThanOrEqual(
        bounds.left + parent.clientLeft + parent.clientWidth + horizontalRounding,
      );
    }
    if (clip.overflowY !== "visible") {
      expect(box.top - extent, `${label} top`).toBeGreaterThanOrEqual(
        bounds.top + parent.clientTop - 0.5,
      );
      expect(box.bottom + extent, `${label} bottom`).toBeLessThanOrEqual(
        bounds.top + parent.clientTop + parent.clientHeight + 0.5,
      );
    }
  }
}

it("reaches both held tables in the keyboard sequence and opens the focused one", async () => {
  const { el } = await mountHandheldFloor({ barTables: tables });
  const opened = vi.fn();
  el.addEventListener("open-bar-table", opened);
  const [first, second] = shortcutsOf(el);
  await userEvent.keyboard("{Tab}");
  first!.focus();
  await userEvent.tab();
  expect(el.shadowRoot!.activeElement).toBe(second);
  expectUnclippedOutline(second!);
  await userEvent.keyboard("{Enter}");
  expect(opened).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ detail: { tableId: "t2", held: true } }),
  );
});

it.each(["ltr", "rtl"])(
  "keeps keyboard focus visible while selection is deferred, in %s",
  async (direction) => {
    const before = { width: innerWidth, height: innerHeight };
    await page.viewport(390, 844);
    try {
      const { el, host } = await mountHandheldFloor({
        barTables: Array.from({ length: 10 }, (_, i) => ({
          tableId: `t${i + 1}`,
          name: `T${i + 1}`,
          unsent: true,
          current: false,
          held: false,
        })),
      });
      host.dir = direction;
      const selected = vi.fn();
      el.addEventListener("open-bar-table", (event) => selected((event as CustomEvent).detail));
      const tabs = shortcutsOf(el);
      tabs[0]!.focus();
      const scrollY = window.scrollY;
      for (let index = 1; index < tabs.length; index += 1) await userEvent.tab();
      expect(el.shadowRoot!.activeElement).toBe(tabs[9]);
      expect(selected).not.toHaveBeenCalled();
      const strip = el.shadowRoot!.querySelector<HTMLElement>(".bar-tables")!;
      await vi.waitFor(() => {
        const box = tabs[9]!.getBoundingClientRect();
        const view = strip.getBoundingClientRect();
        expect(box.left).toBeGreaterThanOrEqual(view.left - 1);
        expect(box.right).toBeLessThanOrEqual(view.right + 1);
      });
      expect(window.scrollY).toBe(scrollY);
      expect(tabs[9]!.hasAttribute("aria-current")).toBe(false);
      await userEvent.keyboard("{Enter}");
      expect(selected).toHaveBeenCalledExactlyOnceWith({ tableId: "t10", held: false });
    } finally {
      await page.viewport(before.width, before.height);
    }
  },
);
