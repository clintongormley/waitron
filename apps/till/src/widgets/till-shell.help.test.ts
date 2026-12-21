import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { html, render, type LitElement } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { currentHelpMode, setHelpMode } from "@waitron/ui";
import { cleanupWidgets, mountWidget, openTillMore } from "./test-helpers.js";
import "./till-shell.js";
import type { TillShell } from "./till-shell.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { spanishLocaleLabel } from "../../test/i18n/till-app-text.js";
import { helpText } from "../i18n/help-strings.js";

const loadLocales = async () => [
  { code: "en-GB", label: "English" },
  { code: "es-ES", label: spanishLocaleLabel },
];

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

const settle = async (el: TillShell) => {
  await frame();
  await frame();
  await el.updateComplete;
};

let originalLocale = currentLocale();
let originalViewport = { width: 0, height: 0 };

beforeEach(() => {
  originalLocale = currentLocale();
  originalViewport = { width: window.innerWidth, height: window.innerHeight };
});

afterEach(async () => {
  setHelpMode(false);
  cleanupWidgets();
  setLocale(originalLocale);
  await page.viewport(originalViewport.width, originalViewport.height);
});

const switchOf = (el: TillShell) =>
  el.shadowRoot!.querySelector<HTMLElement & LitElement>('[data-test="help-switch"]');
const buttonOf = (el: TillShell) => switchOf(el)!.shadowRoot!.querySelector("button")!;
/** Every `[popover]:popover-open` in the document, inside shadow roots too. */
function openPopovers(root: Document | ShadowRoot = document): Element[] {
  const found: Element[] = [];
  for (const node of root.querySelectorAll("*")) {
    if (node.matches("[popover]:popover-open")) found.push(node);
    if (node.shadowRoot) found.push(...openPopovers(node.shadowRoot));
  }
  return found;
}

const handheld: Partial<TillShell> = {
  formFactor: "phone-portrait",
  activeScreen: "floor",
  operatorName: "Ana",
  loadLocales,
};

const till: Partial<TillShell> = {
  formFactor: "till",
  activeScreen: "counter",
  operatorName: "Ana",
  loadLocales,
};

describe("till-shell's Help switch", () => {
  it.each([
    [handheld, 390],
    [handheld, 1280],
    [till, 320],
    [till, 1280],
  ] as const)("keeps Help reachable at %j %ipx", async (props, width) => {
    await page.viewport(width, 844);
    const { el } = await mountWidget<TillShell>("till-shell", props);
    await settle(el);
    const more = await openTillMore(el);
    const help = switchOf(el)!;
    await help.updateComplete;
    expect(help.closest("wt-row-actions")).toBe(more);
    expect(el.shadowRoot!.querySelectorAll("wt-help-switch")).toHaveLength(1);
    const r = buttonOf(el).getBoundingClientRect();
    expect(r.width).toBeGreaterThanOrEqual(44);
    expect(r.height).toBeGreaterThanOrEqual(44);
    expect(r.left).toBeGreaterThanOrEqual(0);
    expect(r.top).toBeGreaterThanOrEqual(0);
    expect(r.right).toBeLessThanOrEqual(window.innerWidth);
    expect(r.bottom).toBeLessThanOrEqual(window.innerHeight);
  });

  it("the switch turns help on and off and reads as pressed", async () => {
    setLocale("en-GB");
    await page.viewport(1280, 844);
    const { el } = await mountWidget<TillShell>("till-shell", till);
    await settle(el);
    await openTillMore(el);
    await switchOf(el)!.updateComplete;
    const button = buttonOf(el);
    expect(button.getAttribute("aria-label")).toBe(helpText("help.label"));
    expect(button.getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(button);
    expect(currentHelpMode()).toBe(true);
    await vi.waitFor(() => expect(buttonOf(el).getAttribute("aria-pressed")).toBe("true"));
    await openTillMore(el);
    await userEvent.click(buttonOf(el));
    expect(currentHelpMode()).toBe(false);
    await vi.waitFor(() => expect(buttonOf(el).getAttribute("aria-pressed")).toBe("false"));
  });

  it("the badge size inside the shell is 32px with a 24px circle", async () => {
    await page.viewport(1280, 844);
    const { el } = await mountWidget<TillShell>("till-shell", till);
    const child = document.createElement("div");
    el.appendChild(child);
    await settle(el);
    const style = getComputedStyle(child);
    expect(style.getPropertyValue("--wt-help-badge-target").trim()).toBe("32px");
    expect(style.getPropertyValue("--wt-help-badge-size").trim()).toBe("24px");
  });

  it("help stays on and the switch reads as pressed after a language change", async () => {
    setLocale("en-GB");
    await page.viewport(1280, 844);
    const host = document.createElement("div");
    document.body.appendChild(host);
    try {
      const draw = () =>
        render(
          keyed(
            currentLocale(),
            html`<till-shell
              formFactor="till"
              activeScreen="counter"
              operatorName="Ana"
              .loadLocales=${loadLocales}
            ></till-shell>`,
          ),
          host,
        );
      draw();
      const first = host.querySelector("till-shell")!;
      await settle(first);
      await openTillMore(first);
      await switchOf(first)!.updateComplete;
      await userEvent.click(buttonOf(first));
      expect(currentHelpMode()).toBe(true);
      setLocale("es-ES");
      draw();
      const second = host.querySelector("till-shell")!;
      expect(second).not.toBe(first);
      await settle(second);
      await switchOf(second)!.updateComplete;
      expect(buttonOf(second).getAttribute("aria-pressed")).toBe("true");
      expect(buttonOf(second).getAttribute("aria-label")).toBe(helpText("help.label", "es-ES"));
      expect(openPopovers()).toEqual([]);
    } finally {
      host.remove();
    }
  });
});
