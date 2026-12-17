import "../till-app-icons.js";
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
  usePhoneFont,
} from "../widgets/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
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
  ["es-ES", 390],
  ["es-ES", 1024],
  ["en-GB", 390],
  ["en-GB", 1024],
] as const)("keeps %s sign-in actions readable at %i px", async (locale, width) => {
  setLocale(locale);
  await pageAt(width, 844);
  const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
    deviceId: "paired-till",
    api: {
      login: () => new Promise<never>(() => {}),
      listStaff: async () => [
        { personId: "p1", displayName: "Marta Ruiz" },
        { personId: "p2", displayName: "Maria Jose Fernandez-Castellanos" },
      ],
    } as unknown as TillApi,
  });
  await expect.poll(() => el.shadowRoot!.querySelector("[data-person]")).not.toBeNull();
  await userEvent.click(el.shadowRoot!.querySelector("[data-person]")!);
  await document.fonts.ready;
  for (const selector of [".cancel", ".submit"]) {
    const range = document.createRange();
    range.selectNodeContents(el.shadowRoot!.querySelector(selector)!);
    expect(range.getClientRects().length).toBe(1);
  }
  await userEvent.click(el.shadowRoot!.querySelector(".cancel")!);
  await userEvent.click(el.shadowRoot!.querySelector("[data-person=p2]")!);
  const submit = el.shadowRoot!.querySelector(".submit")!;
  const label = document.createRange();
  label.selectNodeContents(submit);
  expect(label.getClientRects().length).toBe(1);
  expect(
    submit.getBoundingClientRect().width - label.getBoundingClientRect().width,
  ).toBeGreaterThanOrEqual(16);
  const restingWidth = submit.getBoundingClientRect().width;
  await userEvent.keyboard("1234{Enter}");
  await expect.poll(() => submit.hasAttribute("loading")).toBe(true);
  expect(submit.getBoundingClientRect().width).toBe(restingWidth);
});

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
  const clear = el
    .shadowRoot!.querySelector("till-numeric-pad")!
    .shadowRoot!.querySelector('[data-key="clear"]')!
    .shadowRoot!.querySelector("button")!;
  expect(getComputedStyle(clear).fontSize).toBe("14px");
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

it.each([
  ["gl-ES", 620],
  ["en-GB", 620],
  ["gl-ES", 844],
])(
  "keeps Log in and Not Alex still and takes the full-disk refusal's room from above them on a 390 px phone in %s at %i px",
  async (locale, height) => {
    setLocale(locale);
    await pageAt(PHONE, height);
    const { el, host } = await mountWidget<TillLockScreen>("till-lock-screen", {
      deviceId: "paired-till",
      api: {
        login: vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 }),
        listStaff: vi.fn().mockResolvedValue([{ personId: "p1", displayName: "Alex" }]),
        getLocales: vi.fn().mockResolvedValue({ locales: [], venueDefault: locale }),
      } as unknown as TillApi,
    });
    host.id = "app";
    host.style.display = "flex";
    host.style.flexDirection = "column";
    el.style.flex = "1 1 auto";
    el.style.minHeight = "0";
    await expect.poll(() => el.shadowRoot!.querySelector("[data-person=p1]")).not.toBeNull();
    await userEvent.click(el.shadowRoot!.querySelector("[data-person=p1]")!);
    const rect = (selector: string) =>
      el.shadowRoot!.querySelector(selector)!.getBoundingClientRect();
    const keys = () => [
      ...el
        .shadowRoot!.querySelector("till-numeric-pad")!
        .shadowRoot!.querySelectorAll("[data-key]"),
    ];
    const resting = { logIn: rect(".submit"), cancel: rect(".cancel"), pad: rect(".pad-wrap") };

    await userEvent.keyboard("1234{Enter}");
    await expect.poll(() => el.shadowRoot!.querySelector(".form-message")).not.toBeNull();
    const words = el.shadowRoot!.querySelector(".form-message > span")!;
    expect(words.textContent).toBe(codeMessage("storage.disk_full", locale));
    expect(words.getBoundingClientRect().height).toBeGreaterThan(
      1.5 * parseFloat(getComputedStyle(words).lineHeight),
    );

    const logIn = rect(".submit");
    const cancel = rect(".cancel");
    expect(logIn.top).toBe(resting.logIn.top);
    expect(logIn.bottom).toBe(resting.logIn.bottom);
    expect(cancel.top).toBe(resting.cancel.top);
    expect(cancel.bottom).toBe(resting.cancel.bottom);
    expect(logIn.bottom).toBeLessThanOrEqual(height);
    const line = rect(".form-message");
    const pad = rect(".pad-wrap");
    expect(resting.pad.bottom - pad.bottom).toBeGreaterThanOrEqual(line.height);
    expect(line.top - pad.bottom).toBeGreaterThanOrEqual(16);
    for (const key of keys()) expect(key.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  },
);

/** Sign-in for Alex in Galician, whose full-disk sentence is long, under `notice`, in the phone font
 * so that the sentence wraps alike on every test machine. */
async function underNotice(
  notice: "low storage" | "signed out by another device",
  height: number,
  scale: number,
) {
  setLocale("gl-ES");
  await pageAt(PHONE, height, scale);
  await usePhoneFont();
  const { el, host } = await mountWidget<TillLockScreen>("till-lock-screen", {
    deviceId: "paired-till",
    notices:
      notice === "low storage"
        ? [
            {
              owner: "box",
              key: "storage.space_low",
              code: "storage.space_low",
              severity: "warning",
              params: {},
            },
          ]
        : [],
    loggedOutByOther: notice === "signed out by another device",
    api: {
      login: vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 }),
      listStaff: vi.fn().mockResolvedValue([{ personId: "p1", displayName: "Alex" }]),
      getLocales: vi.fn().mockResolvedValue({ locales: [], venueDefault: "gl-ES" }),
    } as unknown as TillApi,
  });
  host.id = "app";
  host.style.display = "flex";
  host.style.flexDirection = "column";
  el.style.flex = "1 1 auto";
  el.style.minHeight = "0";
  await expect.poll(() => el.shadowRoot!.querySelector("[data-person=p1]")).not.toBeNull();
  await userEvent.click(el.shadowRoot!.querySelector("[data-person=p1]")!);
  const rect = (selector: string) =>
    el.shadowRoot!.querySelector(selector)!.getBoundingClientRect();
  const resting = { logIn: rect(".submit"), cancel: rect(".cancel") };
  expect(resting.logIn.bottom).toBeLessThanOrEqual(height);
  await userEvent.keyboard("1234{Enter}");
  await expect.poll(() => el.shadowRoot!.querySelector(".form-message")).not.toBeNull();
  const keys = [
    ...el.shadowRoot!.querySelector("till-numeric-pad")!.shadowRoot!.querySelectorAll("[data-key]"),
  ];
  return {
    el,
    rect,
    resting,
    keyHeights: () => keys.map((key) => key.getBoundingClientRect().height),
  };
}

function expectNoticeFirstLine(el: TillLockScreen) {
  const notices = el.shadowRoot!.querySelector(".pin-notices")!;
  const words = document
    .createTreeWalker(notices.querySelector("[role=status]")!, NodeFilter.SHOW_TEXT, {
      acceptNode: (text) => (text.textContent!.trim() ? 1 : 3),
    })
    .nextNode()!;
  const range = document.createRange();
  range.selectNodeContents(words);
  expect(notices.scrollTop).toBe(0);
  expect(range.getClientRects()[0]!.bottom).toBeLessThanOrEqual(
    notices.getBoundingClientRect().bottom,
  );
}

it.each([
  ["low storage", 550, 100],
  ["signed out by another device", 560, 100],
  ["low storage", 650, 130],
  ["low storage", 620, 130],
] as const)(
  "keeps Log in and Not Alex still when the full-disk refusal shows under a %s notice on a 390 × %i px phone in gl-ES at %i per cent text, the keys and then the notice giving up its room",
  async (notice, height, scale) => {
    const { el, rect, resting, keyHeights } = await underNotice(notice, height, scale);

    expect(rect(".submit").top).toBe(resting.logIn.top);
    expect(rect(".submit").bottom).toBe(resting.logIn.bottom);
    expect(rect(".cancel").top).toBe(resting.cancel.top);
    expect(rect(".cancel").bottom).toBe(resting.cancel.bottom);
    expectNoticeFirstLine(el);
    for (const key of keyHeights()) expect(key).toBeGreaterThanOrEqual(44);
    if (rect(".pin-notices").height < 44)
      for (const key of keyHeights()) expect(key).toBeCloseTo(44, 0);
  },
);

it("keeps every key at 44 px and lets the page scroll to Log in when the full-disk refusal cannot fit, on a 390 × 564 px phone in gl-ES at 130 per cent text", async () => {
  const { el, rect, resting, keyHeights } = await underNotice("low storage", 564, 130);

  for (const key of keyHeights()) expect(key).toBeCloseTo(44, 0);
  expect(rect(".pin-notices").height).toBeLessThan(44);
  expectNoticeFirstLine(el);
  const moved = rect(".submit").top - resting.logIn.top;
  expect(moved).toBeLessThan(rect(".form-message").height / 2);
  for (const part of [document.documentElement, document.body])
    expect(getComputedStyle(part).overflowY).toBe("visible");
  el.shadowRoot!.querySelector(".cancel")!.scrollIntoView({ block: "end" });
  expect(rect(".submit").top).toBeGreaterThanOrEqual(0);
  expect(rect(".cancel").bottom).toBeLessThanOrEqual(564);
});

it("keeps Forgot PIN's keys at 48 px when its code is refused on a 390 × 550 px phone", async () => {
  await pageAt(PHONE, 550);
  const { el, host } = await mountWidget<TillLockScreen>("till-lock-screen", {
    deviceId: "paired-till",
    api: {
      recoverPin: vi.fn((step: string) =>
        step === "check" ? Promise.reject({ code: "server.internal" }) : Promise.resolve(undefined),
      ),
      listStaff: vi.fn().mockResolvedValue([{ personId: "p1", displayName: "Alex" }]),
      getLocales: vi.fn().mockResolvedValue({ locales: [], venueDefault: "en-GB" }),
    } as unknown as TillApi,
  });
  host.id = "app";
  host.style.display = "flex";
  host.style.flexDirection = "column";
  el.style.flex = "1 1 auto";
  el.style.minHeight = "0";
  await expect.poll(() => el.shadowRoot!.querySelector("[data-person=p1]")).not.toBeNull();
  await userEvent.click(el.shadowRoot!.querySelector("[data-person=p1]")!);
  await userEvent.click(el.shadowRoot!.querySelector(".recovery-link")!);
  await expect.poll(() => el.shadowRoot!.querySelector(".recovery-back")).not.toBeNull();
  const keyHeights = () => [
    ...[
      ...el
        .shadowRoot!.querySelector("till-numeric-pad")!
        .shadowRoot!.querySelectorAll("[data-key]"),
    ].map((key) => key.getBoundingClientRect().height),
  ];
  expect(keyHeights().length).toBeGreaterThan(0);
  for (const height of keyHeights()) expect(height).toBeGreaterThanOrEqual(48);
  await userEvent.keyboard("024680");
  await expect
    .poll(() => el.shadowRoot!.querySelector(".pin-screen > .form-message")?.textContent)
    .toContain(codeMessage("server.internal"));
  for (const height of keyHeights()) expect(height).toBeGreaterThanOrEqual(48);
});

it("keeps the sign-in's notice, heading and menu button 16 px from both edges on a 390 px phone", async () => {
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
  const language = part("wt-row-actions");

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
