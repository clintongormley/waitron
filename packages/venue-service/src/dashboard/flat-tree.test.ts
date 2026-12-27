import { afterEach, expect, it } from "vitest";
import { flatParent, visibleTop } from "./flat-tree.js";

const added: HTMLElement[] = [];
afterEach(() => added.splice(0).forEach((element) => element.remove()));

function box(style: string, parent: Node = document.body): HTMLElement {
  const element = document.createElement("div");
  element.style.cssText = style;
  parent.appendChild(element);
  added.push(element);
  return element;
}

it("climbs out of a component through the slot an element is drawn in", () => {
  const host = box("");
  const root = host.attachShadow({ mode: "open" });
  const frame = box("", root);
  const slot = frame.appendChild(document.createElement("slot"));
  const child = box("", host);
  expect(flatParent(child)).toBe(slot);
  expect(flatParent(slot)).toBe(frame);
  expect(flatParent(frame)).toBe(host);
});

it("measures from the lowest box that scrolls up and down, below its border", () => {
  const outer = box("position:fixed;top:40px;height:300px;overflow-y:auto;border-top:5px solid");
  const host = box("margin-top:30px", outer);
  const root = host.attachShadow({ mode: "open" });
  const inner = box("height:100px;overflow-y:scroll;border-top:3px solid", root);
  inner.appendChild(document.createElement("slot"));
  const label = box("height:500px", host);
  expect(visibleTop(label)).toBe(78);
  // Scrolled out of sight, the inner box starts above the outer one.
  inner.style.marginTop = "-60px";
  expect(visibleTop(label)).toBe(45);
  outer.style.overflowY = "clip";
  inner.style.overflowY = "hidden";
  expect(visibleTop(label)).toBe(0);
});
