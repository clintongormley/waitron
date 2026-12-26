import { WAITRON_CHOICES, themeSheet } from "@waitron/ui-core/theme";
import { deriveTheme } from "@waitron/ui-core/theme/waitron";
import { afterAll, afterEach, beforeAll, describe, expect, onTestFinished, test } from "vitest";
import { page } from "vitest/browser";
import { cleanup, host, loadPhoneFont, PHONE_FONT } from "../test-helpers.js";
import { mountThemed } from "../a11y-helpers.js";
import "../index.js";
import type { WtTopBar } from "./wt-top-bar.js";

afterEach(async () => {
  cleanup();
  await page.viewport(1280, 900);
});

describe("a wrapping heading in the phone font", () => {
  let phoneFont: FontFace;
  beforeAll(async () => {
    phoneFont = await loadPhoneFont();
  });
  afterAll(() => {
    document.fonts.delete(phoneFont);
  });

  test.each([
    [390, 125],
    [390, 130],
    [390, 200],
    [412, 130],
    [430, 125],
  ])("large titles fit between Back and actions at %i px, %i percent", async (width, scale) => {
    const bar = (await mountThemed(
      `<wt-top-bar single-line back-label="Back" heading="Pay">
        <wt-icon-button slot="action" icon="check" label="Equipment"></wt-icon-button>
      </wt-top-bar>`,
      "light",
    )) as WtTopBar;
    host.style.inlineSize = width + "px";
    bar.style.setProperty("--wt-font-family", PHONE_FONT);
    if (scale === 200) {
      const root = document.documentElement.style;
      const previous = root.fontSize;
      onTestFinished(() => {
        root.fontSize = previous;
      });
      root.fontSize = "32px";
    } else {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(
        themeSheet(deriveTheme({ ...WAITRON_CHOICES, textScale: scale === 125 ? 125 : 130 })),
      );
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      onTestFinished(() => {
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((item) => item !== sheet);
      });
    }
    const back = bar.shadowRoot!.querySelector<HTMLElement>(".back-label")!;
    if (scale !== 200) expect(getComputedStyle(back).fontSize).toBe("18px");
    const action = bar.querySelector("[slot=action]")!;
    const positions = () =>
      [back, action].map((el) => {
        const { x, y } = el.getBoundingClientRect();
        return [x, y];
      });
    const before = positions();
    bar.singleLine = false;
    bar.heading = "Enter the amount of cash in the drawer";
    bar.subtitle = "The drawer at the far end of the bar";
    await bar.updateComplete;
    for (const part of bar.shadowRoot!.querySelectorAll(".title, .subtitle")) {
      expect(part.scrollWidth).toBe(part.clientWidth);
      const range = document.createRange();
      range.selectNodeContents(part.querySelector("slot") ?? part);
      for (const line of range.getClientRects()) {
        expect(line.left).toBeGreaterThan(back.getBoundingClientRect().right);
        expect(line.right).toBeLessThan(action.getBoundingClientRect().left);
        expect(line.bottom).toBeLessThanOrEqual(bar.getBoundingClientRect().bottom + 1);
      }
    }
    expect(back.scrollWidth).toBe(back.clientWidth);
    expect(positions()).toEqual(before);
    bar.singleLine = true;
    bar.innerHTML =
      '<span slot="title">An unusually long name for a table by the front door</span>';
    await bar.updateComplete;
    const title = bar.shadowRoot!.querySelector(".title")!;
    expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);
  });

  test.each([
    ["Mark the bill unpaid"],
    ["Mark the bill unpaid and leave the table free for the next booking"],
  ])("leaves the whole Back label readable: %s", async (heading) => {
    const element = await mountThemed(
      `<wt-top-bar wrap-heading heading="${heading}" back-label="Table 123"></wt-top-bar>`,
      "light",
    );
    element.style.setProperty("--wt-font-family", PHONE_FONT);
    host.style.inlineSize = "390px";
    const back = element.shadowRoot!.querySelector<HTMLElement>(".back-label")!;
    const title = element.shadowRoot!.querySelector("h2")!;
    expect(getComputedStyle(back).fontFamily).toBe(PHONE_FONT);
    expect(getComputedStyle(title).fontFamily).toBe(PHONE_FONT);
    expect(back.scrollWidth).toBeLessThanOrEqual(back.clientWidth);
    expect(back.getBoundingClientRect().right).toBeLessThanOrEqual(
      title.getBoundingClientRect().left,
    );
  });

  test.each([
    [false, "cuts it"],
    [true, "with keep-back, wraps the short title instead, still centred, and leaves it whole"],
  ])(
    "beside a short title, a one-word Back label wider than its usual room: %s %s",
    async (keep) => {
      const element = await mountThemed(
        `<wt-top-bar wrap-heading ${keep ? "keep-back" : ""} heading="Extra paid on top" subtitle="Refund · A/1042" back-label="Adjustments"></wt-top-bar>`,
        "light",
      );
      element.style.setProperty("--wt-font-family", PHONE_FONT);
      host.style.inlineSize = "390px";
      await (element as WtTopBar).updateComplete;
      const back = element.shadowRoot!.querySelector<HTMLElement>(".back-label")!;
      const title = element.shadowRoot!.querySelector<HTMLElement>(".title")!;
      expect(back.scrollWidth > back.clientWidth).toBe(!keep);
      const range = document.createRange();
      range.selectNodeContents(title);
      const lines = new Set([...range.getClientRects()].map((line) => Math.round(line.top)));
      expect(lines.size).toBe(keep ? 2 : 1);
      const bar = element.getBoundingClientRect();
      const box = title.getBoundingClientRect();
      expect(Math.abs(box.left - bar.left - (bar.right - box.right))).toBeLessThan(1);
      expect(back.getBoundingClientRect().right).toBeLessThanOrEqual(box.left);
      expect(element.shadowRoot!.querySelectorAll("wt-button:not([inert] *)")).toHaveLength(1);
    },
  );

  test("keeps a one-line title over its subtitle in a 56 px bar", async () => {
    const element = await mountThemed(
      `<wt-top-bar wrap-heading heading="Cancel the bill" subtitle="Table 4" back-label="Bill 1"></wt-top-bar>`,
      "light",
    );
    element.style.setProperty("--wt-font-family", PHONE_FONT);
    host.style.inlineSize = "390px";
    const title = element.shadowRoot!.querySelector<HTMLElement>(".title")!;
    expect(getComputedStyle(title).fontFamily).toBe(PHONE_FONT);
    const range = document.createRange();
    range.selectNodeContents(title);
    expect(new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size).toBe(1);
    expect(element.shadowRoot!.querySelector("header")!.getBoundingClientRect().height).toBe(56);
  });

  test("balances a two-line title, keeping a table's name with its number", async () => {
    const element = await mountThemed(
      `<wt-top-bar wrap-heading heading="Seat at Courtyard 4" subtitle="2 people" back-label="Tables"></wt-top-bar>`,
      "light",
    );
    element.style.setProperty("--wt-font-family", PHONE_FONT);
    host.style.inlineSize = "390px";
    const title = element.shadowRoot!.querySelector<HTMLElement>(".title")!;
    expect(getComputedStyle(title).fontFamily).toBe(PHONE_FONT);
    const text = document.createTreeWalker(title, NodeFilter.SHOW_TEXT).nextNode()!;
    const range = document.createRange();
    const lineOf = (offset: number) => {
      range.setStart(text, offset);
      range.setEnd(text, offset + 1);
      return Math.round(range.getBoundingClientRect().top);
    };
    const content = text.textContent!;
    const tops = new Set(
      [...content].flatMap((character, offset) => (character === " " ? [] : [lineOf(offset)])),
    );
    expect(tops.size).toBe(2);
    const courtyard = content.indexOf("Courtyard");
    expect(lineOf(courtyard)).toBe(lineOf(content.indexOf("4")));
    expect(lineOf(courtyard)).toBeGreaterThan(lineOf(0));
  });

  test("keeps a two-line title over its subtitle a space clear of the bar's top and bottom", async () => {
    const element = await mountThemed(
      `<wt-top-bar wrap-heading heading="Refund in progress" subtitle="A/1042" back-label="A/1042"></wt-top-bar>`,
      "light",
    );
    element.style.setProperty("--wt-font-family", PHONE_FONT);
    host.style.inlineSize = "390px";
    const header = element.shadowRoot!.querySelector("header")!;
    const title = element.shadowRoot!.querySelector<HTMLElement>(".title")!;
    const subtitle = element.shadowRoot!.querySelector<HTMLElement>(".subtitle")!;
    expect(getComputedStyle(title).fontFamily).toBe(PHONE_FONT);
    const linesOf = (text: HTMLElement) => {
      const range = document.createRange();
      range.selectNodeContents(text);
      return [...range.getClientRects()];
    };
    const titleLines = linesOf(title);
    expect(new Set(titleLines.map((line) => Math.round(line.top))).size).toBe(2);
    const space = parseFloat(getComputedStyle(element).getPropertyValue("--wt-space-1"));
    expect(space).toBeGreaterThan(0);
    const bar = header.getBoundingClientRect();
    const top = Math.min(...titleLines.map((line) => line.top));
    const bottom = Math.max(...linesOf(subtitle).map((line) => line.bottom));
    expect(top - bar.top).toBeGreaterThanOrEqual(space);
    const border = parseFloat(getComputedStyle(header).borderBlockEndWidth);
    expect(bar.bottom - border - bottom).toBeGreaterThanOrEqual(space);
  });
});
