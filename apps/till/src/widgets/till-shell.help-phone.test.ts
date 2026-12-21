import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { LitElement } from "lit";
import { setHelpMode } from "@waitron/ui";
import { cleanupWidgets, mountWidget, openTillMore } from "./test-helpers.js";
import "./till-shell.js";
import type { TillShell } from "./till-shell.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { spanishLocaleLabel } from "../../test/i18n/till-app-text.js";

const loadLocales = async () => [
  { code: "en-GB", label: "English" },
  { code: "es-ES", label: spanishLocaleLabel },
];

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

const settle = async (el: TillShell) => {
  for (let i = 0; i < 4; i += 1) {
    await frame();
    await el.updateComplete;
  }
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

const LONG_NAME = "Alex Morgan Smith Jones";

const till: Partial<TillShell> = {
  formFactor: "till",
  activeScreen: "counter",
  operatorName: LONG_NAME,
  transferAvailable: true,
  loadLocales,
};

const zones: Partial<TillShell> = {
  counterZones: [
    { id: "z1", name: "Downstairs bar" },
    { id: "z2", name: "Terrace" },
  ],
  selectedCounterZoneId: "z1",
};

it("keeps Help the same height as Log out in More on wide Counter", async () => {
  setLocale("en-GB");
  await page.viewport(1280, 800);
  const { el } = await mountWidget<TillShell>("till-shell", { ...till, ...zones });
  await settle(el);
  const bar = el.shadowRoot!.querySelector("[data-floor-bar]")!;
  const help = bar.querySelector<HTMLElement & LitElement>("wt-help-switch")!;
  const menu = await openTillMore(el);
  await help.updateComplete;
  const button = help.shadowRoot!.querySelector("button")!;
  const logout = menu.querySelector(".logout")!;
  expect(logout.getBoundingClientRect().height).toBe(48);
  expect(button.getBoundingClientRect().height).toBe(44);
  expect(menu.querySelector("[data-floor-help]")!.getBoundingClientRect().height).toBe(48);
  expect(menu.querySelector("[data-floor-help] wt-help-switch")).toBe(help);
});
