import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { LitElement } from "lit";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import "./till-shell.js";
import type { TillShell } from "./till-shell.js";
import { currentLocale, setLocale } from "../i18n/t.js";

const loadLocales = async () => [
  { code: "en-GB", label: "English" },
  { code: "es-ES", label: "Spanish" },
];

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

let originalLocale = currentLocale();
let originalViewport = { width: 0, height: 0 };

beforeEach(() => {
  originalLocale = currentLocale();
  originalViewport = { width: window.innerWidth, height: window.innerHeight };
});

afterEach(async () => {
  cleanupWidgets();
  setLocale(originalLocale);
  await page.viewport(originalViewport.width, originalViewport.height);
});

const lineCount = (node: Node): number => {
  const range = document.createRange();
  range.selectNodeContents(node);
  return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
};

describe("till-shell's corner with Choose another device at phone width", () => {
  it.each(
    (["kds", "kiosk"] as const).flatMap((name) =>
      ([320, 390] as const).flatMap((width) =>
        (["en-GB", "es-ES"] as const).map((locale) => [name, width, locale] as const),
      ),
    ),
  )(
    "on a %s at %ipx (%s) the corner lines up with the page's content and the button's label takes at most two lines",
    async (name, width, locale) => {
      setLocale(locale);
      await page.viewport(width, 844);
      const props: Partial<TillShell> =
        name === "kiosk"
          ? { formFactor: "phone-portrait", kiosk: true, loadLocales, canChooseDevice: true }
          : { formFactor: "kds", loadLocales, canChooseDevice: true };
      const { el, host } = await mountWidget<TillShell>("till-shell", props);
      // As the till's index.html pads its page at phone width.
      host.style.setProperty("--wt-page-padding", "var(--wt-space-2)");
      host.style.padding = "var(--wt-page-padding)";
      const content = document.createElement("div");
      content.textContent = "Kitchen";
      el.appendChild(content);
      await frame();
      await frame();
      await el.updateComplete;
      const corner = el.shadowRoot!.querySelector<HTMLElement>(".language-corner")!;
      const children = [...corner.children] as (HTMLElement & LitElement)[];
      await Promise.all(children.map((child) => child.updateComplete));
      const edges = content.getBoundingClientRect();
      expect(edges.left).toBeGreaterThan(0);
      const sw = corner.querySelector<HTMLElement>("[data-switch-device]")!;
      expect(Math.abs(sw.getBoundingClientRect().left - edges.left)).toBeLessThanOrEqual(1);
      expect(lineCount(sw)).toBeLessThanOrEqual(2);
      const buttonRow = children.find((child) => child.contains(sw))!;
      const rowBottom = buttonRow.getBoundingClientRect().bottom;
      const icons = children.filter((child) => child !== buttonRow);
      expect(icons.length).toBeGreaterThan(0);
      for (const icon of icons) {
        expect(icon.getBoundingClientRect().top, icon.localName).toBeGreaterThanOrEqual(
          rowBottom - 1,
        );
      }
      const last = children.at(-1)!.getBoundingClientRect();
      expect(Math.abs(last.right - edges.right)).toBeLessThanOrEqual(1);
      for (const child of children) {
        const r = child.getBoundingClientRect();
        expect(r.left, child.localName).toBeGreaterThanOrEqual(edges.left - 1);
        expect(r.right, child.localName).toBeLessThanOrEqual(edges.right + 1);
        expect(r.width, child.localName).toBeGreaterThan(0);
      }
    },
  );
});
