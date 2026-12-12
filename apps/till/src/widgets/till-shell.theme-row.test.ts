import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets, declareTouchScreen, mountWidget, openTillMore } from "./test-helpers.js";
import "./till-shell.js";
import type { TillShell } from "./till-shell.js";
import { currentLocale, setLocale } from "../i18n/t.js";

const locale = currentLocale();
let forgetTouchScreen = (): void => {};
beforeEach(() => {
  setLocale("en-GB");
  forgetTouchScreen = declareTouchScreen();
});
afterEach(async () => {
  forgetTouchScreen();
  cleanupWidgets();
  setLocale(locale);
  await page.viewport(1280, 900);
});

/** The drawn text node reading `text` in `root` or its shadow roots, never inside the bar itself. */
function drawnText(root: Node, text: string): Text | undefined {
  if (root instanceof Element && root.localName === "wt-segmented-control") return undefined;
  if (root.nodeType === Node.TEXT_NODE && root.textContent!.trim() === text) return root as Text;
  const shadow = root instanceof Element && root.shadowRoot ? [...root.shadowRoot.childNodes] : [];
  for (const child of [...shadow, ...root.childNodes]) {
    const found = drawnText(child, text);
    if (found) return found;
  }
  return undefined;
}

function textBox(text: Text): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(text);
  return range.getBoundingClientRect();
}

function barBox(bar: Element): DOMRect {
  return bar.shadowRoot!.querySelector('[role="radiogroup"]')!.getBoundingClientRect();
}

function expectThemeRow(menu: Element) {
  const theme = menu.querySelector("[data-test=theme-row]")!;
  const label = drawnText(theme, "Theme")!;
  const box = theme.getBoundingClientRect();
  const bar = barBox(theme.querySelector("wt-segmented-control")!);
  expect(textBox(label).left).toBeGreaterThan(box.left);
  expect(bar.left - textBox(label).right).toBeGreaterThanOrEqual(8);
  expect(bar.right).toBeLessThan(box.right);
}

it.each([390, 1024])("at %ipx, This device aligns Theme with the sheet insets", async (width) => {
  await page.viewport(width, 844);
  const { el } = await mountWidget<TillShell>("till-shell", {
    formFactor: "phone-portrait",
    activeScreen: "counter",
    operatorName: "Ana",
  });
  const menu = await openTillMore(el, "phone");
  expect(menu.querySelector("wt-language-chooser")).toBeNull();
  expectThemeRow(menu);
});

it("keeps Theme aligned on a till without a touch screen", async () => {
  forgetTouchScreen();
  await page.viewport(1024, 768);
  const { el } = await mountWidget<TillShell>("till-shell", {
    formFactor: "till",
    activeScreen: "counter",
    operatorName: "Ana",
  });
  const menu = await openTillMore(el, "phone");
  expectThemeRow(menu);
});
