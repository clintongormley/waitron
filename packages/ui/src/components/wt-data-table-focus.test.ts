import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, mountInShadowRoot } from "../test-helpers.js";
import { revealFocusedTableControl } from "./wt-data-table-focus.js";

afterEach(cleanup);

/** A 200px box over a 500px row whose last cell is pinned to its end:
 * cells at 0–150, 150–450 and the pinned one 50px wide, so the pinned cell covers 150–200. */
async function table(buttonStyle = "outline: none"): Promise<ShadowRoot> {
  const first = await mountInShadowRoot(`<div class="scroll">
      <table>
        <tr>
          <td class="first"><button class="near">Near</button></td>
          <td class="second"><button class="far">Far</button><button class="wide">Wide</button></td>
          <td data-pinned="end"><button class="menu">Menu</button></td>
        </tr>
      </table>
    </div>
    <style>
      .scroll { margin-inline-start: 40px; inline-size: 200px; overflow: auto; }
      table { border-collapse: collapse; }
      td { padding: 0; }
      td.first { min-inline-size: 150px; inline-size: 150px; }
      td.second { min-inline-size: 300px; inline-size: 300px; position: relative; }
      td[data-pinned] { position: sticky; inset-inline-end: 0; min-inline-size: 50px; inline-size: 50px; }
      button { display: block; padding: 0; border: 0; inline-size: 100px; ${buttonStyle}; }
      .menu { inline-size: 50px; }
      .wide { position: absolute; inset-block-start: 0; inset-inline-start: 0; inline-size: 280px; }
    </style>`);
  return first.getRootNode() as ShadowRoot;
}

function reveal(root: ShadowRoot, selector: string): HTMLElement {
  const control = root.querySelector<HTMLElement>(selector)!;
  revealFocusedTableControl(control, [control, control.closest("td")!], root);
  return root.querySelector<HTMLElement>(".scroll")!;
}

it("scrolls a control hidden under the pinned column just clear of it", async () => {
  const root = await table();
  expect(reveal(root, ".far").scrollLeft).toBe(100);
});

it("leaves a control clear of the pinned column where it is", async () => {
  const root = await table();
  root.querySelector(".scroll")!.scrollLeft = 20;
  expect(reveal(root, ".near").scrollLeft).toBe(20);
});

it("scrolls the focus ring clear of the pinned column too", async () => {
  const root = await table("outline: 2px solid; outline-offset: 3px");
  expect(reveal(root, ".far").scrollLeft).toBe(105);
});

it("counts no ring for a control drawn without an outline, whatever its offset", async () => {
  const root = await table("outline: none; outline-offset: 10px");
  expect(reveal(root, ".far").scrollLeft).toBe(100);
});

it("keeps the start of a control wider than the space beside the pinned column in view", async () => {
  const root = await table();
  expect(reveal(root, ".wide").scrollLeft).toBe(150);
});

it("does not scroll for a control inside the pinned column itself", async () => {
  const root = await table();
  expect(reveal(root, ".menu").scrollLeft).toBe(0);
});

it("ignores a focus that is not inside a table cell", async () => {
  const root = await table();
  const control = root.querySelector<HTMLElement>(".far")!;
  expect(() => revealFocusedTableControl(control, [control], root)).not.toThrow();
  expect(root.querySelector(".scroll")!.scrollLeft).toBe(0);
});

it("does not fail for a cell with no parent row", async () => {
  const root = (await mountInShadowRoot("<span></span>")).getRootNode() as ShadowRoot;
  const cell = document.createElement("td");
  const control = cell.appendChild(document.createElement("button"));
  root.append(cell);
  expect(cell.parentElement).toBeNull();
  expect(() => revealFocusedTableControl(control, [control, cell], root)).not.toThrow();
});

it("leaves alone a cell drawn in another table's shadow root", async () => {
  const root = await table();
  const other = (await mountInShadowRoot("<span></span>")).getRootNode() as ShadowRoot;
  const control = root.querySelector<HTMLElement>(".far")!;
  revealFocusedTableControl(control, [control, control.closest("td")!], other);
  expect(root.querySelector(".scroll")!.scrollLeft).toBe(0);
});

it.each(["ltr", "rtl"])(
  "reveals the checkbox and its outline behind the first column (%s)",
  async (dir) => {
    const root = await table("outline: 2px solid; outline-offset: 3px");
    const scroll = root.querySelector<HTMLElement>(".scroll")!;
    scroll.dir = dir;
    root.querySelector(".menu")!.closest("td")!.removeAttribute("data-pinned");
    const first = root.querySelector(".first")!;
    first.setAttribute("data-pinned", "start");
    (first as HTMLElement).style.cssText = "inset-inline-start: 0; inset-inline-end: auto";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.style.cssText =
      "margin: 0; margin-inline-start: 15px; outline: 2px solid; outline-offset: 3px";
    root.querySelector(".far")!.replaceWith(checkbox);
    const sign = dir === "rtl" ? -1 : 1;

    root.addEventListener("focusin", (event) =>
      revealFocusedTableControl(event.target as Element, event.composedPath(), root),
    );
    for (const reverse of [false, true]) {
      root.querySelector<HTMLElement>(reverse ? ".wide" : ".near")!.focus({ preventScroll: true });
      scroll.scrollLeft = sign * (reverse ? 180 : 50);
      await userEvent.keyboard(reverse ? "{Shift>}{Tab}{/Shift}" : "{Tab}");
      expect(root.activeElement).toBe(checkbox);
      expect(scroll.scrollLeft * sign).toBeLessThanOrEqual(10);
    }
  },
);
