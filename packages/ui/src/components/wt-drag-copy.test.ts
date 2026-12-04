import { css } from "lit";
import { afterEach, expect, test } from "vitest";
import { cleanup, mount } from "../test-helpers.js";
import {
  createDragCopy,
  dragCopyStyles,
  dragGapStyles,
  fitDragRowPaint,
  placeDragCopyBelowPointer,
} from "./wt-drag-copy.js";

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

test("draws only the label when the caller leaves out the grip", async () => {
  const host = await mount("<div></div>");
  const copy = createDragCopy(host, "Mains", { grip: false });
  expect(copy.textContent).toBe("Mains");
  expect(copy.querySelector("wt-icon")).toBeNull();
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

test("fits both sides of the dashed outline inside a horizontally scrolled table", async () => {
  const scroller = await mount(`
    <div class="scroll" style="width: 200px; overflow-x: auto">
      <table style="width: 500px; border-collapse: collapse"><tbody><tr><td>Name</td></tr></tbody></table>
    </div>
  `);
  const row = scroller.querySelector("tr")!;
  const style = css`
    tr {
      position: relative;
    }
    tr::after {
      ${dragGapStyles}
    }
  `;
  const sheet = style.styleSheet!;
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  try {
    scroller.scrollLeft = 36;
    expect(scroller.scrollLeft).toBe(36);
    fitDragRowPaint(row);
    const box = getComputedStyle(row, "::after");
    expect(box.left).toBe("44px");
    expect(box.right).toBe("272px");
  } finally {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
      (current) => current !== sheet,
    );
  }
});

test("keeps whole-tile paint and fits the dashed gap to the full tile", async () => {
  const host = await mount("<div></div>");
  host.style.setProperty("--wt-color-primary", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-shadow-2", "rgb(7, 8, 9) 0px 0px 0px 1px");
  const root = host.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [dragCopyStyles.styleSheet!];
  root.innerHTML = `
    <div class="drag-copy" data-whole-tile style="width: 120px">
      <div style="background: rgb(1, 2, 3)">Tile</div>
    </div>
    <div data-drag-gap="tile" style="position: relative; width: 120px; height: 80px"></div>
  `;
  const copy = root.querySelector(".drag-copy")!;
  const style = getComputedStyle(copy);
  expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(style.padding).toBe("0px");
  expect(getComputedStyle(copy.firstElementChild!).backgroundColor).toBe("rgb(1, 2, 3)");
  expect(style.outlineColor).toBe("rgb(4, 5, 6)");
  expect(style.outlineStyle).toBe("solid");
  expect(style.boxShadow).toBe("rgb(7, 8, 9) 0px 0px 0px 1px");
  expect(style.rotate).toBe("-1.5deg");
  const gap = getComputedStyle(root.querySelector("[data-drag-gap]")!, "::after");
  expect(gap.inset).toBe("0px");
  expect(gap.borderTopStyle).toBe("dashed");
});
