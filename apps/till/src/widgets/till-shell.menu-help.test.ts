import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import { setHelpMode, type WtMenuRow } from "@waitron/ui";
import { cleanupWidgets, mountWidget, openTillMore } from "./test-helpers.js";
import "./till-shell.js";
import type { TillShell } from "./till-shell.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { helpEn, helpEs } from "../i18n/help-strings.js";

type Lit = HTMLElement & LitElement;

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
  setLocale("en-GB");
});

afterEach(async () => {
  setHelpMode(false);
  cleanupWidgets();
  setLocale(originalLocale);
  await page.viewport(originalViewport.width, originalViewport.height);
});

const handheld: Partial<TillShell> = {
  formFactor: "phone-portrait",
  activeScreen: "floor",
  operatorName: "Ana",
  affordances: ["find-bill", "station", "expo", "schedule"],
  canSwitchProfile: true,
  transferAvailable: true,
  loadLocales,
};

const till: Partial<TillShell> = {
  formFactor: "till",
  activeScreen: "counter",
  operatorName: "Ana",
  affordances: ["find-bill", "schedule", "station", "expo"],
  canSwitchProfile: true,
  loadLocales,
};

const forms = { handheld: [handheld, 320], till: [till, 1280] } as const;

async function mountShell(props: Partial<TillShell>, width: number): Promise<TillShell> {
  await page.viewport(width, 844);
  const { el } = await mountWidget<TillShell>("till-shell", props);
  await frame();
  await frame();
  await el.updateComplete;
  return el;
}

const popupOf = (menu: Lit) => menu.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
const isOpen = (popover: HTMLElement) => popover.matches(":popover-open");

/** The option whose label is set by the sheet. */
function option(menu: Lit, label: string) {
  const found = [...menu.querySelectorAll("wt-menu-row")].find((row) => row.label === label);
  expect(found, label).toBeDefined();
  return found!;
}

const inner = (button: Lit) => button.shadowRoot!.querySelector("button")!;

function badgeOf(row: Lit): Lit | null {
  return row.shadowRoot!.querySelector<Lit>("wt-help-tooltip");
}

function badgeButton(button: Lit): HTMLButtonElement {
  return badgeOf(button)!.shadowRoot!.querySelector("button")!;
}

function boxOf(button: Lit): HTMLElement {
  return badgeOf(button)!.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
}

/** The labels of the options in `menu` drawn with a visible badge. */
async function badged(menu: Lit): Promise<string[]> {
  const rows = [...menu.querySelectorAll("wt-menu-row")];
  await Promise.all(rows.map((row) => row.updateComplete));
  return rows
    .filter((row) => row.shadowRoot!.querySelector("wt-help-tooltip")?.checkVisibility())
    .map((row) => row.label);
}

function deepActiveElement(): Element | null {
  let focused = document.activeElement;
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
  return focused;
}

async function settleBadges(menu: Lit): Promise<void> {
  const rows = [...menu.querySelectorAll<Lit>("wt-menu-row")];
  await Promise.all(rows.map((row) => row.updateComplete));
  await Promise.all(
    rows.map((row) => row.shadowRoot!.querySelector<Lit>("wt-help-tooltip")?.updateComplete),
  );
}

describe("till-shell's menu badges", () => {
  it.each(["handheld", "till"] as const)(
    "with help on, the This device layer badges Hardware and Profile: %s",
    async (form) => {
      const [props, width] = forms[form];
      setHelpMode(true);
      const el = await mountShell(props, width);
      const more = await openTillMore(el, "phone");
      await settleBadges(more);
      expect(await badged(more)).toEqual([t("equipment.open"), t("profile.open")]);
      expect(badgeOf(option(more, t("about.title")))).toBeNull();
    },
  );

  it.each([
    ["handheld", 320, "profile.open", "open-profile"],
    ["till", 1280, "equipment.open", "open-equipment"],
  ] as const)(
    "a tap on a badge opens its box, leaves the menu open and does not run the option: %s %s",
    async (form, width, key, event) => {
      setHelpMode(true);
      const el = await mountShell(forms[form][0], width);
      const ran = vi.fn();
      el.addEventListener(event, ran);
      const menu = await openTillMore(el, "phone");
      await settleBadges(menu);
      const choice = option(menu, t(key));
      await userEvent.click(badgeButton(choice));
      await vi.waitFor(() => expect(isOpen(boxOf(choice))).toBe(true));
      expect(isOpen(popupOf(menu))).toBe(true);
      expect(ran).not.toHaveBeenCalled();
    },
  );

  it("Escape closes the box first and puts focus on its badge, then closes the menu", async () => {
    setHelpMode(true);
    const el = await mountShell(till, 1280);
    const more = await openTillMore(el, "phone");
    await settleBadges(more);
    const settings = option(more, t("equipment.open"));
    await userEvent.click(badgeButton(settings));
    await vi.waitFor(() => expect(isOpen(boxOf(settings))).toBe(true));
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(isOpen(boxOf(settings))).toBe(false));
    expect(isOpen(popupOf(more))).toBe(true);
    expect(deepActiveElement()).toBe(badgeButton(settings));
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(isOpen(popupOf(more))).toBe(false));
  });

  it("Tab goes from an option to its badge to the next option", async () => {
    setHelpMode(true);
    const el = await mountShell(till, 1280);
    const more = await openTillMore(el, "phone");
    await settleBadges(more);
    const settings = option(more, t("equipment.open"));
    inner(settings).focus();
    await userEvent.keyboard("{Tab}");
    expect(deepActiveElement()).toBe(badgeButton(settings));
    await userEvent.keyboard("{Tab}");
    expect(deepActiveElement()).toBe(inner(option(more, t("profile.open"))));
  });

  it("with help off there is no badge and no extra Tab stop", async () => {
    const el = await mountShell(till, 1280);
    const more = await openTillMore(el, "phone");
    await settleBadges(more);
    expect(await badged(more)).toEqual([]);
    const settings = option(more, t("equipment.open"));
    inner(settings).focus();
    await userEvent.keyboard("{Tab}");
    expect(deepActiveElement()).toBe(inner(option(more, t("profile.open"))));
  });

  it("turns Help on from the narrow sheet and reveals the badges in This device", async () => {
    const el = await mountShell(handheld, 390);
    const more = await openTillMore(el);
    expect(
      more.querySelector('[data-floor-layer-link="phone"] [data-floor-layer-copy]')?.textContent,
    ).toBe(t("floor.menu_device"));
    await userEvent.click(inner(more.querySelector<Lit>("wt-help-switch")!));
    await openTillMore(el, "phone");
    await settleBadges(more);
    expect(isOpen(popupOf(more))).toBe(true);
    expect(await badged(more)).toEqual([t("equipment.open"), t("profile.open")]);
  });

  it("a tap on the option itself runs it and closes the menu, with help on", async () => {
    setHelpMode(true);
    const el = await mountShell(handheld, 320);
    const ran = vi.fn();
    el.addEventListener("open-profile", ran);
    const more = await openTillMore(el, "phone");
    await settleBadges(more);
    await userEvent.click(inner(option(more, t("profile.open"))));
    expect(ran).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(isOpen(popupOf(more))).toBe(false));
  });

  it.each([
    ["en-GB", helpEn],
    ["es-ES", helpEs],
  ] as const)(
    "the badge is named 'Help: <option>' in English and 'Ayuda: <option>' in Spanish: %s",
    async (locale, table) => {
      setLocale(locale);
      setHelpMode(true);
      const el = await mountShell(till, 1280);
      const more = await openTillMore(el, "phone");
      await settleBadges(more);
      expect(more.querySelector<WtMenuRow>("wt-menu-row.equipment")?.label).toBe("Hardware");
      for (const key of ["profile.open", "equipment.open"] as const) {
        const label = t(key);
        expect(badgeButton(option(more, label)).getAttribute("aria-label")).toBe(
          table["help.badge_label"].replace("{part}", label),
        );
      }
      const help = (row: Lit) => row.closest("wt-menu-row")!.getAttribute("help");
      expect(help(option(more, t("profile.open")))).toBe(table["help.more.profile"]);
      expect(help(option(more, t("equipment.open")))).toBe(table["help.more.equipment"]);
    },
  );
});
