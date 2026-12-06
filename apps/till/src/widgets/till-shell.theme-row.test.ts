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

const loadLocales = async () => [
  { code: "es-ES", label: "Spanish" },
  { code: "en-GB", label: "English" },
];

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

/** What a reader compares between the two rows: the label's look, where it starts, where the bar ends. */
function rowLook(row: Element, label: string, popup: Element) {
  const text = drawnText(row, label)!;
  expect(text, `${label} is drawn`).toBeDefined();
  const style = getComputedStyle(text.parentElement!);
  const bar =
    row.querySelector("wt-segmented-control") ??
    row.shadowRoot!.querySelector("wt-segmented-control")!;
  const box = popup.getBoundingClientRect();
  return {
    fontSize: style.fontSize,
    color: style.color,
    fontWeight: style.fontWeight,
    labelInset: Math.round(textBox(text).left - box.left),
    barEndInset: Math.round(box.right - barBox(bar).right),
  };
}

const popupOf = (menu: Element) => menu.shadowRoot!.querySelector("[popover]")!;

it.each([390, 1024])(
  "at %ipx, More's Theme and Language rows use the same type and alignment",
  async (width) => {
    await page.viewport(width, 844);
    const { el } = await mountWidget<TillShell>("till-shell", {
      formFactor: "phone-portrait",
      activeScreen: "counter",
      operatorName: "Ana",
      loadLocales,
    });
    const menu = await openTillMore(el, "phone");
    const language = menu.querySelector("wt-language-chooser")!;
    await expect
      .poll(() => language.shadowRoot!.querySelector("wt-segmented-control")?.options.length)
      .toBe(2);
    const theme = menu.querySelector("[data-test=theme-row]")!;
    const popup = popupOf(menu);
    const themeLook = rowLook(theme, "Theme", popup);
    expect(themeLook).toEqual(rowLook(language, "Language", popup));

    const languageBar = barBox(language.shadowRoot!.querySelector("wt-segmented-control")!);
    const themeBar = barBox(theme.querySelector("wt-segmented-control")!);
    expect(themeBar.top).toBeGreaterThan(languageBar.bottom);
    const gap =
      barBox(theme.querySelector("wt-segmented-control")!).left -
      textBox(drawnText(theme, "Theme")!).right;
    expect(gap).toBeGreaterThanOrEqual(8);
  },
);

it("keeps Theme and Language aligned on a till without a touch screen", async () => {
  forgetTouchScreen();
  await page.viewport(1024, 768);
  const { el } = await mountWidget<TillShell>("till-shell", {
    formFactor: "till",
    activeScreen: "counter",
    operatorName: "Ana",
    loadLocales,
  });
  const menu = await openTillMore(el, "phone");
  const language = menu.querySelector("wt-language-chooser")!;
  await expect
    .poll(() => language.shadowRoot!.querySelector("wt-segmented-control")?.options.length)
    .toBe(2);
  const theme = menu.querySelector("[data-test=theme-row]")!;
  expect(rowLook(theme, "Theme", popupOf(menu))).toEqual(
    rowLook(language, "Language", popupOf(menu)),
  );
});
