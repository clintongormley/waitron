import { html, render } from "lit";
import { afterEach, expect, it } from "vitest";
import { baseStyles } from "./base-styles.js";
import { detailListStyles, detailRow } from "./detail-list.js";
import { applyTokens } from "./tokens/index.js";

let host: HTMLElement | undefined;
afterEach(() => {
  host?.remove();
  host = undefined;
});

function mountList(width: number, value: string) {
  host = document.createElement("div");
  host.style.width = `${width}px`;
  document.body.append(host);
  applyTokens(host);
  host.style.setProperty("--wt-color-text-muted", "rgb(51, 52, 53)");
  const root = host.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [baseStyles, detailListStyles].map((style) => style.styleSheet!);
  render(html`<dl class="details">${detailRow("Business", value)}</dl>`, root);
  return {
    list: root.querySelector<HTMLElement>("dl")!,
    label: root.querySelector<HTMLElement>("dt")!,
    value: root.querySelector<HTMLElement>("dd")!,
  };
}

it("lays a label beside its value", () => {
  const { label, value } = mountList(390, "Bar Pepe SL (B12345678)");
  expect(label.textContent).toBe("Business");
  expect(value.textContent).toBe("Bar Pepe SL (B12345678)");
  const labelBox = label.getBoundingClientRect();
  const valueBox = value.getBoundingClientRect();
  expect(valueBox.left).toBeGreaterThanOrEqual(labelBox.right);
  expect(valueBox.top).toBe(labelBox.top);
  expect(getComputedStyle(label).color).toBe("rgb(51, 52, 53)");
  expect(getComputedStyle(value).margin).toBe("0px");
});

it("wraps a long value instead of overflowing", () => {
  const { list, value } = mountList(320, "a1b2c3d4".repeat(8));
  expect(value.textContent).toHaveLength(64);
  expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth);
  expect(value.getBoundingClientRect().right).toBeLessThanOrEqual(
    list.getBoundingClientRect().right,
  );
  const text = document.createRange();
  text.selectNodeContents(value);
  expect(text.getClientRects().length).toBeGreaterThan(1);
});
