import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { applyTokens } from "@waitron/ui";
import type { LitElement } from "lit";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "../widgets/test-helpers.js";
import type { TillApi } from "../api/client.js";
import type { TillLockScreen } from "./till-lock-screen.js";
import "./till-lock-screen.js";

// The page's own padding reads the tokens from the document, where main.ts applies them.
let rootStyle: string | null = null;
beforeEach(() => {
  rootStyle = document.documentElement.getAttribute("style");
  applyTokens(document.documentElement);
});
afterEach(async () => {
  cleanupWidgets();
  if (rootStyle === null) document.documentElement.removeAttribute("style");
  else document.documentElement.setAttribute("style", rootStyle);
  await resetPage();
});

const PHONE = 390;
const SIDE = 16;

it("keeps the sign-in's notice, heading and language button 16 px from both edges on a 390 px phone", async () => {
  await pageAt(PHONE, 844);
  const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
    api: {
      listStaff: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      getLocales: vi.fn().mockResolvedValue({ locales: [], venueDefault: "en-GB" }),
    } as unknown as TillApi,
    noBoxAnswering: true,
    bootFailed: true,
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  const part = (selector: string) =>
    el.shadowRoot!.querySelector(selector)!.getBoundingClientRect();

  const notice = part("wt-banner[data-no-box]");
  const heading = part("h1.heading");
  const language = part("wt-language-chooser");

  expect(notice.left).toBeCloseTo(SIDE, 0);
  expect(notice.right).toBeCloseTo(PHONE - SIDE, 0);
  expect(heading.left).toBeCloseTo(SIDE, 0);
  expect(language.right).toBeCloseTo(PHONE - SIDE, 0);
  const banner = el.shadowRoot!.querySelector<LitElement>("wt-banner[data-no-box]")!;
  await banner.updateComplete;
  const action = banner.shadowRoot!.querySelector<LitElement>("wt-button[part=action]")!;
  await action.updateComplete;
  expect(action.shadowRoot!.querySelector("[part=button]")!.getBoundingClientRect().height).toBe(
    44,
  );
});

it("floats the no-box panel under Choose your name on a 390 px phone sign-in, over the top of the grey staff shapes, leaving the heading where it sits with no panel", async () => {
  await pageAt(PHONE, 844);
  const checkAgain = vi.fn();
  const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
    api: {
      listStaff: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
      getLocales: vi.fn().mockResolvedValue({ locales: [], venueDefault: "en-GB" }),
    } as unknown as TillApi,
    noBoxAnswering: true,
    bootFailed: true,
  });
  el.addEventListener("check-again", checkAgain);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  const banner = el.shadowRoot!.querySelector<LitElement>("wt-banner[data-no-box]")!;
  await banner.updateComplete;
  const panel = banner.shadowRoot!.querySelector(".panel")!.getBoundingClientRect();
  const heading = el.shadowRoot!.querySelector("h1.heading")!.getBoundingClientRect();
  const shapes = el.shadowRoot!.querySelector(".first-content-read")!.getBoundingClientRect();
  banner.style.display = "none";
  const unshown = el.shadowRoot!.querySelector("h1.heading")!.getBoundingClientRect();
  const unshownShapes = el
    .shadowRoot!.querySelector(".first-content-read")!
    .getBoundingClientRect();
  banner.style.display = "";

  expect(heading.top).toBeCloseTo(unshown.top, 0);
  expect(shapes.top).toBeCloseTo(unshownShapes.top, 0);
  expect(panel.top).toBeGreaterThanOrEqual(heading.bottom);
  expect(panel.top).toBeLessThanOrEqual(shapes.top + 0.5);
  expect(el.shadowRoot!.elementFromPoint(heading.left + 4, heading.top + heading.height / 2)).toBe(
    el.shadowRoot!.querySelector("h1.heading"),
  );
  await userEvent.click(banner.shadowRoot!.querySelector("wt-button[part=action]")!);
  expect(checkAgain).toHaveBeenCalledOnce();
});
