import { render } from "lit";
import { afterEach, expect, it } from "vitest";
import { renderFloorPlaceholders } from "./floor-map-placeholders.js";

const drawn: HTMLElement[] = [];
afterEach(() => {
  for (const element of drawn.splice(0)) element.remove();
});

function shown(template: ReturnType<typeof renderFloorPlaceholders>): HTMLElement {
  const element = document.createElement("div");
  document.body.append(element);
  drawn.push(element);
  render(template, element);
  return element;
}

it("places each remembered rectangle at the view's offset and scale", () => {
  const view = shown(
    renderFloorPlaceholders([{ x: 10, y: 20, width: 3, height: 4 }], { x: 5, y: 7, scale: 2 }),
  );
  const placeholder = view.querySelector<HTMLElement>("wt-placeholder")!;
  expect(placeholder.style.position).toBe("absolute");
  expect([
    placeholder.style.left,
    placeholder.style.top,
    placeholder.style.width,
    placeholder.style.height,
  ]).toEqual(["25px", "47px", "6px", "8px"]);
});

it("draws no rectangles before the view is known", () => {
  const view = shown(renderFloorPlaceholders([{ x: 10, y: 20, width: 3, height: 4 }], null));
  expect(view.querySelector("wt-placeholder")).toBeNull();
  expect(view.querySelector(".map-content")?.hasAttribute("inert")).toBe(true);
});
