import { afterEach, expect, test } from "vitest";
import { cleanup, mount } from "../test-helpers.js";
import { createDragCopy, dragCopyStyles, placeDragCopyBelowPointer } from "./wt-drag-copy.js";

afterEach(cleanup);

test("paints the grip-and-name copy with the host's tokens", async () => {
  const host = await mount("<div></div>");
  host.style.setProperty("--wt-color-surface", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-primary", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-shadow-2", "rgb(7, 8, 9) 0px 0px 0px 1px");
  host.style.setProperty("--wt-radius-md", "7px");
  host.style.setProperty("--wt-field-line-width-active", "3px");
  const root = host.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [dragCopyStyles.styleSheet!];
  const copy = createDragCopy(root, "Mains & sides");

  expect(copy.textContent).toBe("Mains & sides");
  expect(copy.querySelector("wt-icon")?.name).toBe("grip");
  const style = getComputedStyle(copy);
  expect(style.backgroundColor).toBe("rgb(1, 2, 3)");
  expect(style.outlineColor).toBe("rgb(4, 5, 6)");
  expect(style.outlineStyle).toBe("solid");
  expect(style.outlineWidth).toBe("3px");
  expect(style.boxShadow).toBe("rgb(7, 8, 9) 0px 0px 0px 1px");
  expect(style.borderRadius).toBe("7px");
  expect(style.rotate).toBe("-1.5deg");
});

test("anchors a narrow copy to the row as the pointer moves vertically", async () => {
  const host = await mount("<div></div>");
  const root = host.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [dragCopyStyles.styleSheet!];
  const copy = createDragCopy(root, "A short name");
  placeDragCopyBelowPointer(copy, 70, 20, 200);
  expect(getComputedStyle(copy).top).toBe("94px");
  expect(getComputedStyle(copy).left).toBe("20px");
  expect(copy.offsetWidth).toBeLessThan(200);
  copy.querySelector("span")!.textContent = "A long product name that cannot fit on a single line";
  placeDragCopyBelowPointer(copy, 110, 20, 140);
  expect(getComputedStyle(copy).top).toBe("134px");
  expect(getComputedStyle(copy).left).toBe("20px");
  expect(copy.offsetWidth).toBe(140);
});
