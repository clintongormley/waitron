import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, host, mount } from "../test-helpers.js";
import type { WtTextPreview } from "./wt-text-preview.js";
import "../index.js";

afterEach(cleanup);

async function preview(label: string, text: string): Promise<WtTextPreview> {
  const el = (await mount("<wt-text-preview></wt-text-preview>")) as WtTextPreview;
  el.label = label;
  el.text = text;
  await el.updateComplete;
  return el;
}

function block(el: WtTextPreview): HTMLElement {
  return el.shadowRoot!.querySelector("pre")!;
}

it("shows the text as given in a labelled region", async () => {
  const text = '{\n  "code": "route.dish_not_sent",\n  "logs": []\n}';
  const el = await preview("Example report", text);

  expect(block(el).textContent).toBe(text);
  expect(block(el).getAttribute("role")).toBe("region");
  expect(block(el).getAttribute("aria-label")).toBe("Example report");
});

it("takes keyboard focus so a long preview can be scrolled", async () => {
  const el = await preview("Report preview", "line");
  const before = document.createElement("button");
  before.textContent = "Before";
  el.before(before);

  before.focus();
  await userEvent.tab();

  expect(el.shadowRoot!.activeElement).toBe(block(el));
});

it("paints the sunken block from its tokens", async () => {
  const el = await preview("Preview", "x");
  const tokens = {
    "--wt-space-3": "13px",
    "--wt-radius-md": "7px",
    "--wt-font-size-sm": "11px",
    "--wt-font-family-mono": '"Waitron test mono", monospace',
    "--wt-color-surface-sunken": "rgb(1, 2, 3)",
    "--wt-color-text": "rgb(4, 5, 6)",
  };
  for (const [name, value] of Object.entries(tokens)) el.style.setProperty(name, value);

  const style = getComputedStyle(block(el));
  expect({
    padding: style.padding,
    radius: style.borderRadius,
    size: style.fontSize,
    family: style.fontFamily,
    background: style.backgroundColor,
    color: style.color,
  }).toEqual({
    padding: "13px",
    radius: "7px",
    size: "11px",
    family: '"Waitron test mono", monospace',
    background: "rgb(1, 2, 3)",
    color: "rgb(4, 5, 6)",
  });
});

it("wraps a long unbroken line inside a 320 px column", async () => {
  const el = await preview("Preview", `"${"a".repeat(400)}"`);
  host.style.width = "320px";

  const style = getComputedStyle(block(el));
  expect(style.whiteSpace).toBe("pre-wrap");
  expect(style.overflowWrap).toBe("anywhere");
  expect(block(el).scrollWidth).toBeLessThanOrEqual(block(el).clientWidth);
  expect(el.getBoundingClientRect().width).toBeLessThanOrEqual(320);
});
