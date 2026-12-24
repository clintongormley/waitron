import { expect, test, afterEach } from "vitest";
import { cleanup, mount } from "../test-helpers.js";
import { registerIcons, type WtIcon } from "./wt-icon.js";
import "./wt-icon.js";

afterEach(cleanup);

test("renders a registered icon", async () => {
  registerIcons({ check: "M2 8 L6 12 L14 4" });
  const el = await mount('<wt-icon name="check"></wt-icon>');
  const path = el.shadowRoot!.querySelector("path");
  expect(path?.getAttribute("d")).toBe("M2 8 L6 12 L14 4");
});

test("renders nothing for an unregistered icon", async () => {
  const el = await mount('<wt-icon name="nope"></wt-icon>');
  expect(el.shadowRoot!.querySelector("path")).toBeNull();
});

test("inherits colour from its context", async () => {
  registerIcons({ check: "M2 8 L6 12 L14 4" });
  const el = await mount('<wt-icon name="check"></wt-icon>');
  el.style.color = "rgb(4, 5, 6)";
  const svg = el.shadowRoot!.querySelector("svg")!;
  expect(getComputedStyle(svg).fill).toBe("rgb(4, 5, 6)");
});

test("an icon given no name reports an empty one and draws no glyph", async () => {
  const el = await mount("<wt-icon></wt-icon>");
  expect((el as WtIcon).name).toBe("");
  expect(el.getAttribute("name")).toBe("");
  expect(el.shadowRoot!.querySelector("svg")).toBeNull();
});

test("an icon takes the medium size unless another is asked for", async () => {
  registerIcons({ check: "M2 8 L6 12 L14 4" });
  const md = await mount('<wt-icon name="check"></wt-icon>');
  const sm = await mount('<wt-icon name="check" size="sm"></wt-icon>');
  const lg = await mount('<wt-icon name="check" size="lg"></wt-icon>');
  expect((md as WtIcon).size).toBe("md");
  // The size is mirrored onto the host attribute, which is what the size rules select on.
  expect(md.getAttribute("size")).toBe("md");
  const widthOf = (el: HTMLElement) => getComputedStyle(el).width;
  expect(new Set([widthOf(sm), widthOf(md), widthOf(lg)]).size).toBe(3);
});

test.each([
  [
    "account-person",
    "M8 8q-1.1 0-1.88-0.78t-0.78-1.88q0-1.1 0.78-1.88t1.88-0.78q1.1 0 1.88 0.78t0.78 1.88q0 1.1-0.78 1.88t-1.88 0.78ZM2.67 13.33v-1.87q0-0.57 0.29-1.04T3.73 9.7q1.03-0.52 2.1-0.78T8 8.67q1.1 0 2.17 0.26T12.27 9.7q0.48 0.25 0.78 0.72T13.33 11.47v1.87H2.67Zm1.33-1.33h8v-0.53q0-0.18-0.09-0.33T11.67 10.9q-0.9-0.45-1.82-0.68T8 10q-0.93 0-1.85 0.23T4.33 10.9q-0.15 0.08-0.24 0.23t-0.09 0.33v0.53Zm4-5.33q0.55 0 0.94-0.39T9.33 5.33q0-0.55-0.39-0.94T8 4q-0.55 0-0.94 0.39T6.67 5.33q0 0.55 0.39 0.94T8 6.67Zm0-1.33Zm0 6.67Z",
  ],
  [
    "menu-retry",
    "M8 13.33q-2.23 0-3.78-1.55t-1.55-3.78q0-2.23 1.55-3.78t3.78-1.55q1.15 0 2.2 0.47T12 4.5v-1.83h1.33v4.66H8.67v-1.33h2.8q-0.53-0.93-1.46-1.47T8 4q-1.67 0-2.83 1.17t-1.17 2.83q0 1.67 1.17 2.83t2.83 1.17q1.28 0 2.32-0.73t1.45-1.94h1.4q-0.47 1.77-1.9 2.89t-3.27 1.11Z",
  ],
  ["hamburger", "M2 3.5H14V4.8H2ZM2 7.35H14V8.65H2ZM2 11.2H14V12.5H2Z"],
  [
    "download",
    "M7.25 1h1.5v7.13l2.38-2.38 1.06 1.06L8 11 3.81 6.81l1.06-1.06 2.38 2.38ZM2 12.5h12V14H2Z",
  ],
  [
    "warning",
    "M0.67 14 8 1.33 15.33 14ZM2.97 12.67h10.06L8 4ZM8 12a0.67 0.67 0 1 0 0-1.33A0.67 0.67 0 0 0 8 12ZM7.33 10h1.34V6.67H7.33Z",
  ],
  ["chevron-left", "M10.5 2.5L5 8l5.5 5.5 1.1-1.1L7.2 8l4.4-4.4Z"],
  [
    "close-thin",
    "M2 3.06 3.06 2 8 6.94 12.94 2 14 3.06 9.06 8 14 12.94 12.94 14 8 9.06 3.06 14 2 12.94 6.94 8Z",
  ],
  ["chevron-right", "M5.5 2.7 10.8 8l-5.3 5.3-1.1-1.1L8.6 8 4.4 3.8z"],
])("draws the original %s path without app registration", async (name, expected) => {
  const icon = await mount(`<wt-icon name="${name}"></wt-icon>`);
  expect(icon.shadowRoot!.querySelector("path")?.getAttribute("d")).toBe(expected);
});
