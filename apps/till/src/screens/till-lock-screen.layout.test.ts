import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { applyTokens, startVenueTheme, VENUE_THEME_STORAGE_KEY } from "@waitron/ui";
import { FIXTURE_ANSWER } from "@waitron/ui/test/venue-theme-fixture.js";
import { png } from "@waitron/ui/test/venue-logo-fixture.js";
import type { LitElement } from "lit";
import {
  cleanupWidgets,
  mountWidget,
  pageAt,
  resetPage,
  resizeVisibleArea,
  shadowStrength,
} from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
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
  setLocale("en-GB");
  cleanupWidgets();
  if (rootStyle === null) document.documentElement.removeAttribute("style");
  else document.documentElement.setAttribute("style", rootStyle);
  await resetPage();
});

const PHONE = 390;
const SIDE = 16;

it.each([
  ["the venue logo", true, "en-GB", "Alex"],
  ["Choose another device", false, "en-GB", "Alex"],
  ["a longer name", false, "es-ES", "Javier Torres"],
] as const)("keeps Sign in visible with %s", async (_, withLogo, locale, name) => {
  setLocale(locale);
  await pageAt(PHONE, 844);
  const resize = resizeVisibleArea();
  const fetchImpl = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  localStorage.setItem(
    VENUE_THEME_STORAGE_KEY,
    JSON.stringify({
      ...FIXTURE_ANSWER,
      ...(withLogo ? { logo: { light: png(120, 40), dark: null } } : {}),
    }),
  );
  startVenueTheme(document.documentElement, { fetchImpl });
  onTestFinished(() => {
    localStorage.removeItem(VENUE_THEME_STORAGE_KEY);
    startVenueTheme(document.documentElement, { fetchImpl });
  });
  const { el, host } = await mountWidget<TillLockScreen>("till-lock-screen", {
    deviceId: "paired-till",
    canChooseDevice: !withLogo,
    api: {
      login: vi.fn().mockRejectedValue({ code: "server.internal" }),
      listStaff: vi.fn().mockResolvedValue([{ personId: "p1", displayName: name }]),
      getLocales: vi.fn().mockResolvedValue({ locales: [], venueDefault: "en-GB" }),
    } as unknown as TillApi,
  });
  host.id = "app";
  host.style.display = "flex";
  host.style.flexDirection = "column";
  if (!withLogo) {
    // The box notice above Sign in takes 68 px in the demo.
    const notice = document.createElement("wt-banner");
    notice.style.flex = "0 0 68px";
    host.prepend(notice);
  }
  el.style.flex = "1 1 auto";
  el.style.minHeight = "0";
  await expect.poll(() => el.shadowRoot!.querySelector("[data-person=p1]")).not.toBeNull();
  await userEvent.click(el.shadowRoot!.querySelector("[data-person=p1]")!);
  const bottom = () => el.shadowRoot!.querySelector(".submit")!.getBoundingClientRect().bottom;
  const notices = () =>
    el.shadowRoot!.querySelector(".pin-notices")!.getBoundingClientRect().height;
  const key = () =>
    el
      .shadowRoot!.querySelector("till-numeric-pad")!
      .shadowRoot!.querySelector('[data-key="1"]')!
      .getBoundingClientRect().height;
  const nameBottom = el.shadowRoot!.querySelector(".pin-heading")!.getBoundingClientRect().bottom;
  const promptTop = el
    .shadowRoot!.querySelector('.pin-line [role="status"]')!
    .getBoundingClientRect().top;
  expect(promptTop - nameBottom).toBeGreaterThanOrEqual(8);
  const fullNoticeHeight = notices();
  const fullKeyHeight = key();
  expect(bottom()).toBeGreaterThan(620);
  resize(832);
  expect(notices()).toBeLessThan(fullNoticeHeight);
  expect(key()).toBeCloseTo(fullKeyHeight, 1);
  resize(620);
  await expect.poll(bottom).toBeLessThanOrEqual(620);
  expect(notices()).toBe(44);
  expect(key()).toBeGreaterThanOrEqual(48);
  expect(
    el.shadowRoot!.querySelector(".cancel")!.getBoundingClientRect().bottom,
  ).toBeLessThanOrEqual(620);
  const recovery = el.shadowRoot!.querySelector(".recovery-link")!.getBoundingClientRect();
  const screen = el.shadowRoot!.querySelector(".pin-screen")!.getBoundingClientRect();
  expect(recovery.bottom).toBeLessThanOrEqual(620);
  expect(recovery.bottom).toBeLessThanOrEqual(
    el.shadowRoot!.querySelector(".cancel")!.getBoundingClientRect().top,
  );
  expect(recovery.x + recovery.width / 2).toBeCloseTo(screen.x + screen.width / 2, 0);
  if (!withLogo)
    expect(
      el.shadowRoot!.querySelector("[data-switch-device]")!.getBoundingClientRect().bottom,
    ).toBeLessThanOrEqual(620);
  resize(844);
  await expect.poll(bottom).toBeGreaterThan(620);

  await page.viewport(PHONE, 667);
  resize(667);
  expect(key()).toBe(62);
  resize(620);
  const restingBottom = bottom();
  await userEvent.keyboard("1234{Enter}");
  await expect.element(page.getByText(t("login.error"))).toBeVisible();
  expect(el.shadowRoot!.querySelector(".form-message")).not.toBeNull();
  expect(bottom()).toBe(restingBottom);
  expect(bottom()).toBeLessThanOrEqual(620);
  expect(
    el.shadowRoot!.querySelector(".cancel")!.getBoundingClientRect().bottom,
  ).toBeLessThanOrEqual(620);
  expect(key()).toBeGreaterThanOrEqual(48);
});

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

it.each(["en-GB", "es-ES"])(
  "floats the no-box panel under Choose your name on a 390 px phone sign-in in %s, over the top of the staff card with its grey shapes below the panel, leaving the heading where it sits with no panel",
  async (locale) => {
    setLocale(locale);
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
    const firstShape = el
      .shadowRoot!.querySelector(".first-content-read wt-placeholder")!
      .getBoundingClientRect();
    banner.style.display = "none";
    const unshown = el.shadowRoot!.querySelector("h1.heading")!.getBoundingClientRect();
    banner.style.display = "";

    expect(banner.getAttribute("message")).toBe(t("server.none_answering", locale));
    expect(heading.top).toBeCloseTo(unshown.top, 0);
    expect(firstShape.top).toBeGreaterThanOrEqual(panel.bottom);
    expect(panel.top).toBeGreaterThanOrEqual(heading.bottom);
    expect(panel.top).toBeLessThanOrEqual(shapes.top + 0.5);
    expect(
      el.shadowRoot!.elementFromPoint(heading.left + 4, heading.top + heading.height / 2),
    ).toBe(el.shadowRoot!.querySelector("h1.heading"));
    await userEvent.click(banner.shadowRoot!.querySelector("wt-button[part=action]")!);
    expect(checkAgain).toHaveBeenCalledOnce();
  },
);

it("darkens the sign-in's floating no-box panel shadow in dark theme, and keeps the shared shadow alone in light", async () => {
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
  const banner = el.shadowRoot!.querySelector<LitElement>("wt-banner[data-no-box]")!;
  await banner.updateComplete;
  const shadow = () =>
    shadowStrength(getComputedStyle(banner.shadowRoot!.querySelector(".panel")!).boxShadow);
  el.parentElement!.setAttribute("data-theme", "light");
  const light = shadow();
  el.parentElement!.setAttribute("data-theme", "dark");
  const dark = shadow();

  expect(light.painted).toEqual(["rgba(0, 0, 0, 0.16) 0px 8px 24px 0px"]);
  expect(dark.alpha).toBeGreaterThanOrEqual(0.45);
});
