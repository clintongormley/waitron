import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import { setHelpMode } from "@waitron/ui";
import { cleanupWidgets, mountWidget, openTillMore } from "./test-helpers.js";
import "./till-shell.js";
import type { TillShell } from "./till-shell.js";
import { currentLocale, setLocale } from "../i18n/t.js";

const loadLocales = async () => [
  { code: "en-GB", label: "English" },
  { code: "es-ES", label: "Español" },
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

const switchOf = (el: TillShell) =>
  el.shadowRoot!.querySelector<HTMLElement & LitElement>('[data-test="help-switch"]')!;
const moreOf = (el: TillShell) =>
  el.shadowRoot!.querySelector<HTMLElement & LitElement>('header [data-test="more-menu"]');
const barChooser = (el: TillShell) =>
  el.shadowRoot!.querySelector<HTMLElement & LitElement>(".session > wt-language-chooser");
const moreChooser = (el: TillShell) =>
  moreOf(el)?.querySelector<HTMLElement & LitElement>(
    ":scope > wt-language-chooser, :scope > .settings-group > wt-language-chooser",
  ) ?? null;
const popupOf = (el: TillShell) => moreOf(el)!.shadowRoot!.querySelector<HTMLElement>("[popover]")!;

/** True when the chooser is in More, false when on the bar; fails when it is in both or neither. */
function chooserInMore(el: TillShell): boolean {
  expect(el.shadowRoot!.querySelectorAll("wt-language-chooser")).toHaveLength(1);
  return moreChooser(el) !== null;
}

async function openMore(el: TillShell): Promise<void> {
  const menu = moreOf(el)!;
  await menu.updateComplete;
  await userEvent.click(menu.shadowRoot!.querySelector<HTMLButtonElement>("button")!);
  await vi.waitFor(() => expect(popupOf(el).matches(":popover-open")).toBe(true));
}

async function expectTappable(host: HTMLElement & LitElement): Promise<void> {
  await host.updateComplete;
  const r = host.shadowRoot!.querySelector("button")!.getBoundingClientRect();
  expect(r.width).toBeGreaterThanOrEqual(44);
  expect(r.height).toBeGreaterThanOrEqual(44);
  expect(r.left).toBeGreaterThanOrEqual(0);
  expect(r.top).toBeGreaterThanOrEqual(0);
  expect(r.right).toBeLessThanOrEqual(window.innerWidth);
  expect(r.bottom).toBeLessThanOrEqual(window.innerHeight);
}

const handheld: Partial<TillShell> = {
  formFactor: "phone-portrait",
  activeScreen: "floor",
  operatorName: "Ana",
  loadLocales,
};

const LONG_NAME = "Alex Morgan Smith Jones";
const clockedOut = {
  clockAvailable: true,
  clockState: {
    personId: "person",
    businessDay: "2026-12-06",
    state: "out",
    lastEntryId: null,
    firstClockIn: false,
    shiftStart: null,
    breakStart: null,
  },
} satisfies Partial<TillShell>;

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

const widths = [320, 360, 390] as const;
const locales = ["en-GB", "es-ES"] as const;
const cases = widths.flatMap((width) => locales.map((locale) => [width, locale] as const));

const handheldCases = [320, 390, 1024, 2560].flatMap((width) =>
  locales.map((locale) => [width, locale] as const),
);

describe("till-shell's language chooser in More, beside the Help switch", () => {
  it.each(handheldCases)(
    "a handheld keeps the language chooser in More at every width, never on the bar: %ipx in %s",
    async (width, locale) => {
      setLocale(locale);
      await page.viewport(width, 844);
      const { el } = await mountWidget<TillShell>("till-shell", handheld);
      await settle(el);
      expect(barChooser(el)).toBeNull();
      expect(chooserInMore(el)).toBe(true);
      expect(moreChooser(el)!.getAttribute("layout")).toBe("group");
      expect(switchOf(el).parentElement!.classList.contains("session")).toBe(true);
      const head = el.shadowRoot!.querySelector<HTMLElement>(".head")!;
      expect(head.scrollWidth).toBeLessThanOrEqual(head.clientWidth);
      const tabs = el.shadowRoot!.querySelector<HTMLElement>(".head .tabs")!;
      expect(tabs.scrollWidth).toBeLessThanOrEqual(tabs.clientWidth);
      await expectTappable(switchOf(el));
      await expectTappable(moreOf(el)!);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
      // One width per language keeps the run short.
      if (width !== 320) return;
      const picked: string[] = [];
      el.addEventListener("wt-locale-selected", (event) =>
        picked.push((event as CustomEvent<{ code: string }>).detail.code),
      );
      await openMore(el);
      const other = locale === "en-GB" ? "es-ES" : "en-GB";
      const radio = () =>
        moreChooser(el)!
          .shadowRoot!.querySelector("wt-segmented-control")
          ?.shadowRoot?.querySelector<HTMLElement>(`[role="radio"][value="${other}"]`);
      await vi.waitFor(() => expect(radio()).toBeTruthy());
      await userEvent.click(radio()!);
      expect(picked).toEqual([other]);
    },
  );

  it.each(cases)(
    "a till at %ipx in %s without zones keeps the chooser in More and the switch on the bar",
    async (width, locale) => {
      setLocale(locale);
      await page.viewport(width, 844);
      const { el } = await mountWidget<TillShell>("till-shell", till);
      await settle(el);
      expect(chooserInMore(el)).toBe(true);
      expect(moreChooser(el)!.getAttribute("layout")).toBe("group");
      const help = switchOf(el);
      expect(help.nextElementSibling).toBe(moreOf(el));
      expect(moreOf(el)!.querySelector(".operator-label")?.textContent).toBe(LONG_NAME);
      expect(moreOf(el)!.querySelector('[data-test="theme-row"]')).not.toBeNull();
      await expectTappable(help);
      await expectTappable(moreOf(el)!);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
      const tabs = el.shadowRoot!.querySelector<HTMLElement>(".head .tabs")!;
      const box = (tabs.closest(".till-strip") ?? tabs).getBoundingClientRect();
      expect(tabs.children).toHaveLength(2);
      for (const tab of tabs.children) {
        const r = tab.getBoundingClientRect();
        expect(r.width).toBeGreaterThanOrEqual(44);
        expect(r.left).toBeGreaterThanOrEqual(box.left - 0.5);
        expect(r.right).toBeLessThanOrEqual(box.right + 0.5);
      }
    },
  );

  it.each(cases)(
    "a till at %ipx in %s with zones keeps Help in More and languages on its second page",
    async (width, locale) => {
      setLocale(locale);
      await page.viewport(width, 844);
      const { el } = await mountWidget<TillShell>("till-shell", { ...till, ...zones });
      await settle(el);
      const bar = el.shadowRoot!.querySelector("[data-floor-bar]")!;
      expect(barChooser(el)).toBeNull();
      expect(el.shadowRoot!.querySelector("wt-language-chooser")).toBeNull();
      const menu = await openTillMore(el);
      expect(switchOf(el).closest("wt-row-actions")).toBe(menu);
      const chooser = bar.querySelector<HTMLElement & LitElement>("[data-floor-zone-chooser]")!;
      await userEvent.keyboard("{Escape}");
      await expectTappable(chooser);
      await expectTappable(menu);
      await openTillMore(el);
      await expectTappable(switchOf(el));
      await openTillMore(el, "phone");
      const languages = menu.querySelectorAll("wt-language-chooser");
      expect(languages).toHaveLength(1);
      expect(languages[0]!.getAttribute("layout")).toBe("segmented");
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    },
  );

  it.each([handheld, till])(
    "moves the $formFactor operator and clock actions at 800 px",
    async (props) => {
      setLocale("en-GB");
      await page.viewport(799, 844);
      const { el } = await mountWidget<TillShell>("till-shell", {
        ...props,
        ...clockedOut,
      });
      const root = el.shadowRoot!;
      const operator = () =>
        root.querySelector<HTMLElement & LitElement>(".session > .operator-menu");
      const clockIn = (menu: Element) =>
        menu.querySelector<HTMLElement & LitElement>('[data-clock-action="in"]')!;
      const clockAction = vi.fn();
      el.addEventListener("clock-action", clockAction);
      await settle(el);
      expect(operator()).toBeNull();
      await openMore(el);
      expect(moreOf(el)!.querySelector(".operator-label")?.textContent).toBe(props.operatorName);
      await expectTappable(clockIn(moreOf(el)!));
      await userEvent.click(clockIn(moreOf(el)!).shadowRoot!.querySelector("button")!);
      expect(clockAction.mock.calls.map(([event]) => event.detail)).toEqual([{ action: "in" }]);
      await userEvent.keyboard("{Escape}");

      await page.viewport(800, 844);
      await vi.waitFor(() => expect(operator()).not.toBeNull());
      expect(moreOf(el)!.querySelector(".operator-label")).toBeNull();
      await expectTappable(operator()!);
      await userEvent.click(operator()!.shadowRoot!.querySelector("button")!);
      await expectTappable(clockIn(operator()!));
      await userEvent.click(clockIn(operator()!).shadowRoot!.querySelector("button")!);
      expect(clockAction.mock.calls.map(([event]) => event.detail)).toEqual([
        { action: "in" },
        { action: "in" },
      ]);
    },
  );

  it.each([handheld, till])("holds focus in the $formFactor menu on resize", async (props) => {
    setLocale("en-GB");
    await page.viewport(800, 844);
    const { el } = await mountWidget<TillShell>("till-shell", { ...props, ...clockedOut });
    await settle(el);
    const operator = el.shadowRoot!.querySelector(".operator-menu")!;
    await userEvent.click(operator.shadowRoot!.querySelector("button")!);
    const clockIn = operator
      .querySelector('[data-clock-action="in"]')!
      .shadowRoot!.querySelector("button")!;
    clockIn.focus();
    await page.viewport(799, 844);
    await settle(el);
    expect(clockIn.matches(":focus")).toBe(true);
    expect(moreOf(el)!.querySelector(".operator-label")).toBeNull();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector(".operator-menu")).toBeNull());
    expect(moreOf(el)!.shadowRoot!.querySelector("button")!.matches(":focus")).toBe(true);
    await userEvent.keyboard("{Enter}");
    expect(popupOf(el).matches(":popover-open")).toBe(true);
    await page.viewport(800, 844);
    await settle(el);
    expect(moreOf(el)!.querySelector(".operator-label")?.textContent).toBe(props.operatorName);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector(".session > .operator-menu .operator-label")?.textContent,
      ).toBe(props.operatorName),
    );
    expect(moreOf(el)!.querySelector(".operator-label")).toBeNull();
  });

  it("keeps the handheld pending count clear of the More icon", async () => {
    await page.viewport(390, 844);
    const { el } = await mountWidget<TillShell>("till-shell", { ...handheld, transferCount: 2 });
    const more = moreOf(el)!;
    await more.updateComplete;
    const icon = more.shadowRoot!.querySelector("wt-icon")!.getBoundingClientRect();
    const badge = more.querySelector("wt-count-badge")!.getBoundingClientRect();
    expect(badge.left).toBeGreaterThanOrEqual(icon.right - 4);
    expect(badge.top).toBeLessThan(icon.top);
  });

  it("fits a Spanish handheld bar with a long venue name at 700 px", async () => {
    setLocale("es-ES");
    await page.viewport(700, 844);
    const { el } = await mountWidget<TillShell>("till-shell", {
      ...handheld,
      legalName: "The Long Waterfront Restaurant and Garden Dining Room".repeat(3),
    });
    await settle(el);
    expect(el.shadowRoot!.querySelector(".session > .operator")).toBeNull();
    const bar = el.shadowRoot!.querySelector<HTMLElement>("header.head")!;
    expect(bar.scrollWidth).toBeLessThanOrEqual(bar.clientWidth);
    await expectTappable(switchOf(el));
    await expectTappable(moreOf(el)!);
    await openMore(el);
    expect(moreOf(el)!.querySelector(".operator-label")?.textContent).toBe("Ana");
  });

  it("in More the languages sit in the Settings group, after Equipment and before Theme", async () => {
    await page.viewport(320, 844);
    const { el } = await mountWidget<TillShell>("till-shell", handheld);
    await settle(el);
    await openMore(el);
    const chooser = moreChooser(el)!;
    expect(chooser.parentElement!.classList.contains("settings-group")).toBe(true);
    expect(chooser.getAttribute("layout")).toBe("group");
    const before = chooser.previousElementSibling!;
    expect(
      (before.localName === "wt-menu-row" ? before.firstElementChild! : before).classList,
    ).toContain("equipment");
    expect(chooser.nextElementSibling!.getAttribute("data-test")).toBe("theme-row");
  });

  it("picking a language in More asks for it", async () => {
    setLocale("en-GB");
    await page.viewport(320, 844);
    const { el } = await mountWidget<TillShell>("till-shell", handheld);
    await settle(el);
    const picked: string[] = [];
    el.addEventListener("wt-locale-selected", (event) =>
      picked.push((event as CustomEvent<{ code: string }>).detail.code),
    );
    await openMore(el);
    const radio = () =>
      moreChooser(el)!
        .shadowRoot!.querySelector("wt-segmented-control")
        ?.shadowRoot?.querySelector<HTMLElement>('[role="radio"][value="es-ES"]');
    await vi.waitFor(() => expect(radio()).toBeTruthy());
    await userEvent.click(radio()!);
    expect(picked).toEqual(["es-ES"]);
  });
});
