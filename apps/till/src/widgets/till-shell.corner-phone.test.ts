import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { LitElement } from "lit";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import "./till-shell.js";
import type { TillShell } from "./till-shell.js";
import { currentLocale, setLocale } from "../i18n/t.js";

const loadLocales = async () => [
  { code: "en-GB", label: "English" },
  { code: "es-ES", label: "Español" },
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
    "on a %s at %ipx (%s) every control stays on screen and the button's label takes at most two lines",
    async (name, width, locale) => {
      setLocale(locale);
      await page.viewport(width, 844);
      const props: Partial<TillShell> =
        name === "kiosk"
          ? { formFactor: "phone-portrait", kiosk: true, loadLocales, canChooseDevice: true }
          : { formFactor: "kds", loadLocales, canChooseDevice: true };
      const { el } = await mountWidget<TillShell>("till-shell", props);
      await frame();
      await frame();
      await el.updateComplete;
      const corner = el.shadowRoot!.querySelector<HTMLElement>(".language-corner")!;
      const children = [...corner.children] as (HTMLElement & LitElement)[];
      await Promise.all(children.map((child) => child.updateComplete));
      const margin = parseFloat(getComputedStyle(corner).paddingInlineStart);
      expect(margin).toBeGreaterThan(0);
      const sw = corner.querySelector<HTMLElement>("[data-switch-device]")!;
      const swBox = sw.getBoundingClientRect();
      expect(Math.abs(swBox.left - margin)).toBeLessThanOrEqual(1);
      expect(lineCount(sw)).toBeLessThanOrEqual(2);
      for (const child of children) {
        const r = child.getBoundingClientRect();
        expect(r.left, child.localName).toBeGreaterThanOrEqual(margin - 1);
        expect(r.right, child.localName).toBeLessThanOrEqual(window.innerWidth - margin + 1);
        expect(r.width, child.localName).toBeGreaterThan(0);
      }
    },
  );
});
