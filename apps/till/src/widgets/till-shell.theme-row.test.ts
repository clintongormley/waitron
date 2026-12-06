import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtRowActions } from "@waitron/ui";
import { cleanupWidgets, declareTouchScreen, mountWidget } from "./test-helpers.js";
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
  "at %ipx, More's Theme row looks like its Language row, ends its bar as far in as its label starts, sits 8px under the Language bar and draws no line of its own",
  async (width) => {
    await page.viewport(width, 844);
    const { el } = await mountWidget<TillShell>("till-shell", {
      formFactor: "phone-portrait",
      activeScreen: "counter",
      operatorName: "Ana",
      loadLocales,
    });
    const menu = el.shadowRoot!.querySelector<WtRowActions>(
      'header wt-row-actions[data-test="more-menu"]',
    )!;
    await menu.updateComplete;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    const language = menu.querySelector("wt-language-chooser")!;
    await expect
      .poll(() => language.shadowRoot!.querySelector("wt-segmented-control")?.options.length)
      .toBe(2);
    const theme = menu.querySelector("[data-test=theme-row]")!;
    const popup = popupOf(menu);
    const themeLook = rowLook(theme, "Theme", popup);
    expect(themeLook).toEqual(rowLook(language, "Language", popup));
    expect(themeLook.barEndInset).toBe(themeLook.labelInset);
    expect(getComputedStyle(theme).borderBlockEndWidth).toBe("0px");
    const languageBar = barBox(language.shadowRoot!.querySelector("wt-segmented-control")!);
    const themeBar = barBox(theme.querySelector("wt-segmented-control")!);
    expect(Math.round(themeBar.top - languageBar.bottom)).toBe(8);
    const gap =
      barBox(theme.querySelector("wt-segmented-control")!).left -
      textBox(drawnText(theme, "Theme")!).right;
    expect(gap).toBeGreaterThanOrEqual(8);
  },
);

it("on a till without a touch screen, the name menu's Theme row looks like More's Language row, draws no line of its own and leaves the same room below the bar as beside it", async () => {
  forgetTouchScreen();
  await page.viewport(1024, 768);
  const { el } = await mountWidget<TillShell>("till-shell", {
    formFactor: "till",
    activeScreen: "counter",
    operatorName: "Ana",
    loadLocales,
  });
  const more = el.shadowRoot!.querySelector<WtRowActions>(
    'header wt-row-actions[data-test="more-menu"]',
  )!;
  await more.updateComplete;
  await userEvent.click(more.shadowRoot!.querySelector("button")!);
  const language = more.querySelector("wt-language-chooser")!;
  await expect
    .poll(() => language.shadowRoot!.querySelector("wt-segmented-control")?.options.length)
    .toBe(2);
  const languageLook = rowLook(language, "Language", popupOf(more));
  more.hide();

  const name = el.shadowRoot!.querySelector<WtRowActions>("header wt-row-actions.operator-menu")!;
  await name.updateComplete;
  await userEvent.click(name.shadowRoot!.querySelector("button")!);
  const theme = name.querySelector("[data-test=theme-row]")!;
  expect(theme.nextElementSibling, "Theme is the menu's last row").toBeNull();
  const themeLook = rowLook(theme, "Theme", popupOf(name));
  expect(themeLook).toEqual(languageLook);
  expect(themeLook.barEndInset).toBe(themeLook.labelInset);
  const below =
    popupOf(name).getBoundingClientRect().bottom -
    barBox(theme.querySelector("wt-segmented-control")!).bottom;
  expect(Math.round(below)).toBe(themeLook.barEndInset);
  expect(getComputedStyle(theme).borderBlockEndWidth).toBe("0px");
});
