import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { mountThemed } from "../a11y-helpers.js";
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

it.each(["light", "dark"] as const)("paints the sunken block from tokens in %s", async (theme) => {
  const el = (await mountThemed(
    '<wt-text-preview label="Preview" text="x"></wt-text-preview>',
    theme,
  )) as WtTextPreview;
  const reference = document.createElement("div");
  Object.assign(reference.style, {
    padding: "var(--wt-space-3)",
    borderRadius: "var(--wt-radius-md)",
    backgroundColor: "var(--wt-color-surface-sunken)",
    color: "var(--wt-color-text)",
    fontFamily: "var(--wt-font-family-mono)",
    fontSize: "var(--wt-font-size-sm)",
  });
  host.append(reference);

  const style = getComputedStyle(block(el));
  const tokens = getComputedStyle(reference);
  expect(style.paddingTop).toBe(tokens.paddingTop);
  expect(style.borderRadius).toBe(tokens.borderRadius);
  expect(style.backgroundColor).toBe(tokens.backgroundColor);
  expect(style.color).toBe(tokens.color);
  expect(style.fontFamily).toBe(tokens.fontFamily);
  expect(style.fontSize).toBe(tokens.fontSize);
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
