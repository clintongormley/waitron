import { expect, it } from "vitest";
import { jumpToMenuHeading, scrollSource } from "./menu-jump.js";

it("returns to an earlier heading on a scrolled page below the shortcut strip", () => {
  const page = document.scrollingElement!;
  const before = page.scrollTop;
  const menu = document.createElement("div");
  menu.style.cssText = "padding: 200px 0 200vh";
  const heading = document.createElement("h2");
  heading.tabIndex = -1;
  menu.append(heading);
  document.body.append(menu);
  try {
    page.scrollTop = 300;
    expect(heading.getBoundingClientRect().top).toBeLessThan(0);
    expect(scrollSource(menu)).toBe(document);
    jumpToMenuHeading(heading, page, 48);
    expect(heading.getBoundingClientRect().top).toBeCloseTo(48, 0);
    expect(document.activeElement).toBe(heading);
  } finally {
    menu.remove();
    page.scrollTop = before;
  }
});
