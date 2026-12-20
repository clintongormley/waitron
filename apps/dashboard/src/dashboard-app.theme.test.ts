import { SUPPORTED_LOCALES } from "@waitron/shared";
import { commands, page, userEvent } from "vitest/browser";
import {
  chooseTheme,
  startThemeChoice,
  subscribeThemeChoice,
  THEME_STORAGE_KEY,
  type WtRowActions,
  type WtThemeChooser,
} from "@waitron/ui";
import { afterEach, expect, it, vi } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./widgets/test-helpers.js";
import { setLocale } from "./i18n/t.js";
import { DashboardApp } from "./dashboard-app.js";
import type { DashboardApi } from "./api/client.js";
import type { WtWaitronLockup } from "@waitron/ui/src/components/wt-waitron-lockup.js";
import { lockupFileInks } from "@waitron/ui/src/test-helpers.js";
import darkLockup from "../../../packages/ui/brand/waitron-lockup-dark.svg?raw";
import lightLockup from "../../../packages/ui/brand/waitron-lockup.svg?raw";

declare module "vitest/browser" {
  interface BrowserCommands {
    emulateColorScheme: (colorScheme: "light" | "dark" | null) => Promise<void>;
  }
}

afterEach(async () => {
  setLocale("es-ES");
  chooseTheme("device");
  localStorage.removeItem(THEME_STORAGE_KEY);
  await commands.emulateColorScheme(null);
  cleanupWidgets();
});

type Locale = "en-GB" | "es-ES";

/** The signed-out shell's reads, each resolving, so a stray rejection is a finding. */
function stubApi(locale: Locale = "es-ES", onboardingIntent = "prepare"): DashboardApi {
  return {
    getMe: vi.fn().mockRejectedValue({ code: "management_session.required" }),
    forgetLocales: () => {},
    getLocales: vi.fn().mockResolvedValue({
      locales: [
        { code: "es-ES", label: SUPPORTED_LOCALES[0].label },
        { code: "en-GB", label: "English" },
      ],
      venueDefault: locale,
      loginDefault: locale,
      venueName: "Deli Test SL",
      onboardingIntent,
    }),
    getGoogleConfig: vi.fn().mockResolvedValue({ configured: false }),
    putLocale: vi.fn().mockResolvedValue(undefined),
    passkeySignals: vi.fn().mockResolvedValue({
      rpId: "localhost",
      userId: "cDE",
      credentialIds: [],
      name: "manager@example.com",
      displayName: "Manager",
    }),
  } as unknown as DashboardApi;
}

async function mountShell(): Promise<{
  host: HTMLElement;
  lockup: WtWaitronLockup;
  shown: () => Promise<string>;
}> {
  const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api: stubApi() });
  // As main.ts does for the page: the theme choice paints the tokens the lockup reads.
  startThemeChoice(host);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  const lockup = el.shadowRoot!.querySelector<WtWaitronLockup>(
    "[data-test=brand-banner] wt-waitron-lockup",
  )!;
  await lockup.updateComplete;
  const shown = async () => pieceFills(lockup).join(" ");
  return { host, lockup, shown };
}

/** The paint of the lockup's near-black pieces, then the W's sky blue and teal. */
const pieceFills = (lockup: WtWaitronLockup) =>
  [".ink", ".sky", ".teal"].map(
    (piece) => getComputedStyle(lockup.shadowRoot!.querySelector(`svg > ${piece}`)!).fill,
  );

/** A colour token as `on` resolves it. */
function resolvedToken(on: Element, name: string): string {
  const probe = document.createElement("span");
  probe.style.color = getComputedStyle(on).getPropertyValue(name);
  document.body.append(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return value;
}

it("tells the two lockups apart", () => {
  expect(lockupFileInks(darkLockup).join(" ")).not.toBe(lockupFileInks(lightLockup).join(" "));
  expect(lockupFileInks(lightLockup).join(" ")).toMatch(/^rgb\(.*\) rgb\(.*\) rgb\(.*\)$/);
});

it.each([
  ["dark", "light"],
  ["light", "dark"],
] as const)(
  "with %s chosen while the computer is %s, the logo's ink and the brand colour follow the choice and the W's blues stay",
  async (chosen, computer) => {
    await commands.emulateColorScheme(computer);
    const { host, lockup } = await mountShell();
    const before = {
      text: resolvedToken(host, "--wt-color-text"),
      primary: resolvedToken(host, "--wt-color-primary"),
    };
    chooseTheme(chosen);
    await expect.poll(() => resolvedToken(host, "--wt-color-text")).not.toBe(before.text);
    expect(resolvedToken(host, "--wt-color-primary")).not.toBe(before.primary);
    const ink = (chosen === "dark" ? lockupFileInks(darkLockup) : lockupFileInks(lightLockup))[0];
    expect(resolvedToken(host, "--wt-color-text")).toBe(ink);
    expect(pieceFills(lockup)).toEqual([ink, "rgb(113, 207, 235)", "rgb(0, 115, 146)"]);
  },
);

it("with Dark chosen the banner paints the lockup in the dark theme's inks, whatever the computer is set to", async () => {
  await commands.emulateColorScheme("light");
  const { shown } = await mountShell();
  chooseTheme("dark");
  await expect.poll(shown).toBe(lockupFileInks(darkLockup).join(" "));
  await commands.emulateColorScheme("dark");
  await expect.poll(shown).toBe(lockupFileInks(darkLockup).join(" "));
});

it("with Light chosen it paints the light theme's inks, whatever the computer is set to", async () => {
  // The computer is dark before the shell draws, so a stale light drawing cannot pass the first poll.
  await commands.emulateColorScheme("dark");
  const { shown } = await mountShell();
  chooseTheme("light");
  await expect.poll(shown).toBe(lockupFileInks(lightLockup).join(" "));
  await commands.emulateColorScheme("light");
  await expect.poll(shown).toBe(lockupFileInks(lightLockup).join(" "));
});

it("on Follow device it follows the computer, and a change of choice applies at once", async () => {
  const { shown } = await mountShell();
  await commands.emulateColorScheme("dark");
  await expect.poll(shown).toBe(lockupFileInks(darkLockup).join(" "));
  chooseTheme("light");
  await expect.poll(shown).toBe(lockupFileInks(lightLockup).join(" "));
  chooseTheme("device");
  await expect.poll(shown).toBe(lockupFileInks(darkLockup).join(" "));
});

it("a choice saved before the page started is what the logo shows", async () => {
  await commands.emulateColorScheme("light");
  const { host, shown } = await mountShell();
  localStorage.setItem(THEME_STORAGE_KEY, "dark");
  startThemeChoice(host);
  await expect.poll(shown).toBe(lockupFileInks(darkLockup).join(" "));
});

/** A signed-in member of staff, whose shell opens on their own schedule. */
function signedInApi(
  locale: Locale = "en-GB",
  identity = { displayName: "Maya Ellen Patel", email: "maya@example.com" as string | null },
): DashboardApi {
  return {
    ...stubApi(locale),
    getMe: vi.fn().mockResolvedValue({
      personId: "p2",
      ...identity,
      roleIds: ["staff"],
      locale,
      venueLocale: locale,
      sessionDefault: locale,
      venueName: "Deli Test SL",
      permissions: ["payment.take"],
      modules: [],
    }),
    getVenueTheme: vi.fn().mockResolvedValue({ hash: "waitron", css: "", logo: null }),
    getLegalAbout: vi.fn().mockResolvedValue({ release: null, build: "test" }),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en"] }),
    getMenuSettings: vi.fn().mockResolvedValue({
      defaultColor: null,
      dineInVatRate: "10.00",
    }),
    listMyShifts: vi.fn().mockResolvedValue([]),
    listMySwaps: vi.fn().mockResolvedValue([]),
    listMyAbsences: vi.fn().mockResolvedValue([]),
    listAlerts: vi.fn().mockResolvedValue({ visible: false, alerts: [] }),
    getDiskStop: vi.fn().mockResolvedValue({ stopped: false, deleted: null }),
    logout: vi.fn().mockResolvedValue(undefined),
  } as unknown as DashboardApi;
}

async function mountApp(api: DashboardApi, theme?: "light" | "dark") {
  const { el, host } = await mountWidget<DashboardApp>("dashboard-app", { api }, theme);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  return { el, host };
}

const q = <T extends HTMLElement = HTMLElement>(el: DashboardApp, selector: string) =>
  el.shadowRoot!.querySelector<T>(selector);
const bannerChooser = (el: DashboardApp) => q<WtThemeChooser>(el, "[data-test=theme-chooser]");
const inChooser = (el: DashboardApp, test: string) =>
  bannerChooser(el)!.shadowRoot!.querySelector<HTMLElement>(`[data-test=${test}]`)!;
const accountMenu = (el: DashboardApp) => q<WtRowActions>(el, "[data-test=account-menu]")!;
const accountInitials = (el: DashboardApp) =>
  getComputedStyle(q(el, "[slot=trigger]")!, "::before").content;
const menuPopup = (el: DashboardApp) =>
  accountMenu(el).shadowRoot!.querySelector<HTMLElement>("[popover]")!;
const themeBar = (el: DashboardApp) => q(el, "wt-segmented-control[data-test=theme-choices]")!;
const choiceButtons = (el: DashboardApp) => [
  ...themeBar(el).shadowRoot!.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
];
const themeChoice = (el: DashboardApp, choice: string) =>
  choiceButtons(el).find((b) => b.value === choice)!;
const menuTrigger = (el: DashboardApp) =>
  accountMenu(el).shadowRoot!.querySelector<HTMLButtonElement>("button")!;
const bg = (host: HTMLElement) => getComputedStyle(host).getPropertyValue("--wt-color-bg").trim();
const DARK_BG = "#101216";

async function openAccountMenu(el: DashboardApp): Promise<void> {
  accountMenu(el).shadowRoot!.querySelector<HTMLButtonElement>("button")!.click();
  await vi.waitFor(() => expect(menuPopup(el).matches(":popover-open")).toBe(true));
}

it.each(["light", "dark"] as const)(
  "marks the chosen theme with a pale fill and primary ring in %s",
  async (theme) => {
    const { el } = await mountApp(signedInApi("en-GB"), theme);
    await openAccountMenu(el);
    const selected = choiceButtons(el).find((b) => b.getAttribute("aria-checked") === "true")!;
    const style = getComputedStyle(selected);
    expect(style.backgroundColor).toBe(resolvedToken(selected, "--wt-color-row-selected"));
    expect(style.outlineStyle).toBe("solid");
    expect(style.outlineColor).toBe(resolvedToken(selected, "--wt-color-primary"));
  },
);

it("signed out, puts the theme chooser in the banner just before the language chooser", async () => {
  const { el } = await mountApp(stubApi("en-GB"));
  const actions = q(el, ".banner-actions")!;
  expect([...actions.children].map((child) => child.getAttribute("data-test"))).toEqual([
    "problem-report",
    "theme-chooser",
    "language-chooser",
  ]);
});

it("signed in, the banner has no theme chooser and the account menu holds the Theme choices between Account settings and the language choices", async () => {
  const { el } = await mountApp(signedInApi("en-GB"));
  expect(q(el, "[data-test=account-menu]")).not.toBeNull();
  expect(bannerChooser(el)).toBeNull();
  await expect
    .element(accountMenu(el).shadowRoot!.querySelector("button")!)
    .toHaveAccessibleName("Account menu: Maya Ellen Patel");
  expect(accountInitials(el)).toBe('"ME"');
  expect([...accountMenu(el).children].map((child) => child.getAttribute("data-test"))).toEqual([
    null,
    "account-identity",
    null,
    "my-schedule",
    null,
    "profile-row",
    null,
    "theme-row",
    "language-row",
    null,
    "about",
    "logout",
  ]);
  await openAccountMenu(el);
  expect(q(el, "[data-test=account-name]")?.textContent).toBe("Maya Ellen Patel");
  expect(q(el, "[data-test=account-email]")?.textContent?.trim()).toBe("maya@example.com");
  const group = page.elementLocator(accountMenu(el)).getByRole("radiogroup", { name: "Theme" });
  await expect.element(group).toBeVisible();
  const buttons = choiceButtons(el);
  for (const [i, name] of ["Light", "Dark", "Follow device"].entries())
    await expect.element(buttons[i]!).toHaveAccessibleName(name);
  expect(buttons).toHaveLength(3);
  expect(buttons.map((b) => b.getAttribute("aria-checked"))).toEqual(["false", "false", "true"]);
  expect(buttons.map((b) => b.textContent!.trim())).toEqual(["Light", "Dark", "Device"]);
  expect(buttons.map((b) => b.querySelector("wt-icon")?.name)).toEqual([
    "theme-light",
    "theme-dark",
    "theme-screen",
  ]);
  const [light, dark, device] = buttons.map((b) => b.getBoundingClientRect());
  expect(light!.right).toBeLessThan(dark!.left);
  expect(dark!.right).toBeLessThan(device!.left);
  expect(light!.width).toBeCloseTo(device!.width, 0);
});

it("shows one initial and no email row for a one-word name without an email", async () => {
  const { el } = await mountApp(signedInApi("en-GB", { displayName: "Maya", email: null }));
  await openAccountMenu(el);
  expect(accountInitials(el)).toBe('"M"');
  expect(q(el, "[data-test=account-name]")?.textContent).toBe("Maya");
  expect(q(el, "[data-test=account-email]")).toBeNull();
});

it("shows the person icon for a display name with no letters", async () => {
  const { el } = await mountApp(signedInApi("en-GB", { displayName: "123", email: null }));
  await openAccountMenu(el);
  expect(q(el, "[slot=trigger]")).toBeNull();
  expect(accountMenu(el).icon).toBe("account-person");
  expect(q(el, "[data-test=account-name]")?.textContent).toBe("123");
});

it("signed out, a pick in the banner turns the dashboard dark and is kept", async () => {
  await commands.emulateColorScheme("light");
  const { el, host } = await mountApp(stubApi("en-GB"));
  startThemeChoice(host);
  inChooser(el, "theme-trigger").click();
  await bannerChooser(el)!.updateComplete;
  inChooser(el, "theme-dark").click();
  await vi.waitFor(() => expect(bg(host)).toBe(DARK_BG));
  expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
  await el.updateComplete;
  expect(bannerChooser(el)!.active).toBe("dark");
  inChooser(el, "theme-trigger").click();
  await bannerChooser(el)!.updateComplete;
  inChooser(el, "theme-device").click();
  await el.updateComplete;
  expect(host.hasAttribute("data-theme")).toBe(false);
  expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  expect(bannerChooser(el)!.active).toBe("device");
});

it("signed in, a pick in the account menu turns the dashboard dark, closes the menu onto its trigger, and is marked next time", async () => {
  await commands.emulateColorScheme("light");
  const { el, host } = await mountApp(signedInApi("en-GB"));
  startThemeChoice(host);
  await openAccountMenu(el);
  const changes = vi.fn();
  const stop = subscribeThemeChoice(changes);
  try {
    await userEvent.click(themeChoice(el, "dark"));
    await vi.waitFor(() => expect(bg(host)).toBe(DARK_BG));
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    await vi.waitFor(() => expect(menuPopup(el).matches(":popover-open")).toBe(false));
    expect(menuTrigger(el).matches(":focus")).toBe(true);
    expect(changes).toHaveBeenCalledOnce();
  } finally {
    stop();
  }
  await el.updateComplete;
  await openAccountMenu(el);
  expect(choiceButtons(el).map((b) => b.getAttribute("aria-checked"))).toEqual([
    "false",
    "true",
    "false",
  ]);
});

it("signed in, the arrow keys move along the Theme choices with the menu open and Enter commits one pick", async () => {
  await commands.emulateColorScheme("light");
  const { el, host } = await mountApp(signedInApi("en-GB"));
  startThemeChoice(host);
  await openAccountMenu(el);
  const changes = vi.fn();
  const stop = subscribeThemeChoice(changes);
  try {
    (themeBar(el) as HTMLElement).focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(themeChoice(el, "dark").matches(":focus")).toBe(true);
    expect(changes).not.toHaveBeenCalled();
    expect(menuPopup(el).matches(":popover-open")).toBe(true);
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(menuPopup(el).matches(":popover-open")).toBe(false));
    expect(changes).toHaveBeenCalledOnce();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(menuTrigger(el).matches(":focus")).toBe(true);
  } finally {
    stop();
  }
});

it.each([
  ["a click", (radio: HTMLButtonElement) => userEvent.click(radio)],
  [
    "Enter",
    async (radio: HTMLButtonElement) => {
      radio.focus();
      await userEvent.keyboard("{Enter}");
    },
  ],
] as const)(
  "signed in, picking the checked Theme again with %s saves it again and closes the menu onto its trigger",
  async (_, pick) => {
    await commands.emulateColorScheme("light");
    const { el, host } = await mountApp(signedInApi("en-GB"));
    startThemeChoice(host);
    chooseTheme("dark");
    await el.updateComplete;
    await openAccountMenu(el);
    expect(themeChoice(el, "dark").getAttribute("aria-checked")).toBe("true");
    // An unchanged choice notifies nobody, so the save shows the pick reached chooseTheme.
    localStorage.removeItem(THEME_STORAGE_KEY);
    const changes = vi.fn();
    const stop = subscribeThemeChoice(changes);
    try {
      await pick(themeChoice(el, "dark"));
      await vi.waitFor(() => expect(menuPopup(el).matches(":popover-open")).toBe(false));
      expect(menuTrigger(el).matches(":focus")).toBe(true);
      expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
      expect(changes).not.toHaveBeenCalled();
      expect(bg(host)).toBe(DARK_BG);
    } finally {
      stop();
    }
  },
);

it("labels the Theme choices in Spanish", async () => {
  const words = ["Claro", "Oscuro", "Según el dispositivo"];
  const signedOut = await mountApp(stubApi("es-ES"));
  const trigger = inChooser(signedOut.el, "theme-trigger");
  await expect
    .element(trigger.shadowRoot?.querySelector("button") ?? trigger)
    .toHaveAccessibleName("Tema: Según el dispositivo");
  trigger.click();
  await bannerChooser(signedOut.el)!.updateComplete;
  expect(
    ["theme-light", "theme-dark", "theme-device"].map((test) =>
      inChooser(signedOut.el, test).textContent!.trim(),
    ),
  ).toEqual(words);
  cleanupWidgets();
  const signedIn = await mountApp(signedInApi("es-ES"));
  await openAccountMenu(signedIn.el);
  await expect
    .element(
      page.elementLocator(accountMenu(signedIn.el)).getByRole("radiogroup", { name: "Tema" }),
    )
    .toBeVisible();
  const buttons = choiceButtons(signedIn.el);
  expect(buttons).toHaveLength(3);
  for (const [i, word] of words.entries())
    await expect.element(buttons[i]!).toHaveAccessibleName(word);
});

/** Runs `body` at a real viewport size inside the real page's outer margin (`index.html` pads the
 * body by 24px, and by nothing at 48rem or narrower), then restores the size. */
async function atViewport(host: HTMLElement, width: number, body: () => Promise<void>) {
  const before = { width: window.innerWidth, height: window.innerHeight };
  host.style.padding = width > 768 ? "24px" : "0";
  try {
    await page.viewport(width, 800);
    await vi.waitFor(() => expect(window.innerWidth).toBe(width));
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await body();
  } finally {
    await page.viewport(before.width, before.height);
  }
}

it.each(
  (["prepare", "live"] as const).flatMap((intent) =>
    (["en-GB", "es-ES"] as const).flatMap((locale) =>
      [320, 360, 390].map((width) => [width, intent, locale] as const),
    ),
  ),
)(
  "signed out, fits the banner at %ipx with the theme and language choosers on the lockup's row (%s, %s)",
  async (width, intent, locale) => {
    const { el, host } = await mountApp(stubApi(locale, intent));
    await atViewport(host, width, async () => {
      const banner = q(el, "[data-test=brand-banner]")!;
      const box = (selector: string) => q(el, selector)!.getBoundingClientRect();
      const logo = box(".brand-logo");
      const theme = box("[data-test=theme-chooser]");
      const language = box("[data-test=language-chooser]");
      expect(logo.width, "the lockup keeps a readable width").toBeGreaterThanOrEqual(60);
      expect(banner.scrollWidth).toBeLessThanOrEqual(banner.clientWidth);
      const overlaps = (a: DOMRect, b: DOMRect) =>
        Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
      expect(overlaps(theme, logo), "the theme chooser overlaps the lockup").toBe(false);
      expect(overlaps(language, logo), "the language chooser overlaps the lockup").toBe(false);
      expect(overlaps(theme, language), "the two choosers overlap").toBe(false);
      expect(theme.width).toBeGreaterThan(0);
      expect(language.width).toBeGreaterThan(0);
      expect(theme.top, "the theme chooser shares the lockup's row").toBeLessThan(logo.bottom);
      expect(language.top, "the language chooser shares the lockup's row").toBeLessThan(
        logo.bottom,
      );
    });
  },
);

/** The drawn text node reading `text` in `root` or its shadow roots, never inside the bar itself. */
function drawnText(root: Node, text: string): Text | undefined {
  if (root instanceof Element && root.localName === "wt-segmented-control") return undefined;
  if (root.nodeType === Node.TEXT_NODE && root.textContent!.trim() === text) return root as Text;
  const shadow = root instanceof Element && root.shadowRoot ? [...root.shadowRoot.childNodes] : [];
  for (const child of [...shadow, ...root.childNodes]) {
    const found = drawnText(child, text);
    if (found) return found;
  }
  return undefined;
}

function languageArrow(el: DashboardApp): Element {
  return q(el, "[data-test=language-chooser]")!
    .shadowRoot!.querySelector("[data-test=lang-trigger]")!
    .querySelector("wt-icon")!;
}

it.each([1280, 390])(
  "at %ipx, the account menu's Theme row looks like its Language row, its language arrow ends where the Theme bar ends, its language button still takes a press 16px past the arrow, and adds no line under it",
  async (width) => {
    const { el, host } = await mountApp(signedInApi("en-GB"));
    await atViewport(host, width, async () => {
      await openAccountMenu(el);
      const look = (row: Element, label: string, end: Element) => {
        const text = drawnText(row, label)!;
        expect(text, `${label} is drawn`).toBeDefined();
        const range = document.createRange();
        range.selectNodeContents(text);
        const style = getComputedStyle(text.parentElement!);
        return {
          fontSize: style.fontSize,
          color: style.color,
          fontWeight: style.fontWeight,
          labelLeft: Math.round(range.getBoundingClientRect().left),
          end: Math.round(end.getBoundingClientRect().right),
        };
      };
      const theme = q(el, "[data-test=theme-row]")!;
      const language = q(el, "[data-test=language-row]")!;
      expect(
        look(theme, "Theme", themeBar(el).shadowRoot!.querySelector('[role="radiogroup"]')!),
      ).toEqual(look(language, "Language", languageArrow(el)));
      const pressable = q(el, "[data-test=language-chooser]")!
        .shadowRoot!.querySelector("[data-test=lang-trigger]")!
        .shadowRoot!.querySelector("button")!;
      const beyondArrow =
        pressable.getBoundingClientRect().right - languageArrow(el).getBoundingClientRect().right;
      expect(Math.round(beyondArrow), "the button still reaches past its arrow").toBe(16);
      const end = pressable.getBoundingClientRect();
      expect(
        el.shadowRoot!.elementFromPoint(end.right - 2, (end.top + end.bottom) / 2),
        "the button's far end takes a press",
      ).toBe(q(el, "[data-test=language-chooser]"));
      expect(getComputedStyle(theme).borderBlockEndWidth).toBe("0px");
    });
  },
);

it.each(
  ([390, 1280] as const).flatMap((width) =>
    (["light", "dark"] as const).map((theme) => [width, theme] as const),
  ),
)(
  "at %ipx in the %s theme, the account menu's language button shows its whole keyboard focus outline",
  async (width, theme) => {
    const { el, host } = await mountApp(signedInApi("en-GB"), theme);
    await atViewport(host, width, async () => {
      await openAccountMenu(el);
      const trigger = q(el, "[data-test=language-chooser]")!.shadowRoot!.querySelector<HTMLElement>(
        "[data-test=lang-trigger]",
      )!;
      const button = trigger.shadowRoot!.querySelector("button")!;
      button.focus();
      await userEvent.keyboard("{Shift>}{Tab}{/Shift}{Tab}");
      expect(trigger.shadowRoot!.activeElement).toBe(button);
      expect(button.matches(":focus-visible")).toBe(true);
      const style = getComputedStyle(button);
      expect(style.outlineStyle).not.toBe("none");
      expect(parseFloat(style.outlineWidth)).toBeGreaterThan(0);
      const reach = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
      const box = button.getBoundingClientRect();
      const ring = {
        left: box.left - reach,
        right: box.right + reach,
        top: box.top - reach,
        bottom: box.bottom + reach,
      };
      const popup = menuPopup(el);
      expect(getComputedStyle(popup).overflowX, "the menu clips what spills past it").not.toBe(
        "visible",
      );
      let clipper: Element = button;
      while (clipper !== popup) {
        clipper =
          clipper.assignedSlot ??
          clipper.parentElement ??
          (clipper.parentNode as ShadowRoot | null)?.host ??
          popup;
        const clip = getComputedStyle(clipper);
        const at = clipper.getBoundingClientRect();
        const inner = {
          left: at.left + clipper.clientLeft,
          right: at.left + clipper.clientLeft + clipper.clientWidth,
          top: at.top + clipper.clientTop,
          bottom: at.top + clipper.clientTop + clipper.clientHeight,
        };
        const label = `${clipper.localName}[data-test=${clipper.getAttribute("data-test")}]`;
        if (clip.overflowX !== "visible") {
          expect(ring.left, `${label} keeps the outline's start`).toBeGreaterThanOrEqual(
            inner.left - 0.5,
          );
          expect(ring.right, `${label} keeps the outline's end`).toBeLessThanOrEqual(
            inner.right + 0.5,
          );
        }
        if (clip.overflowY !== "visible") {
          expect(ring.top, `${label} keeps the outline's top`).toBeGreaterThanOrEqual(
            inner.top - 0.5,
          );
          expect(ring.bottom, `${label} keeps the outline's bottom`).toBeLessThanOrEqual(
            inner.bottom + 0.5,
          );
        }
      }
    });
  },
);

it("has no accessibility violations with the account menu open, in both themes", async () => {
  for (const theme of ["light", "dark"] as const) {
    const { el, host } = await mountApp(signedInApi("en-GB"), theme);
    await openAccountMenu(el);
    await expectNoA11yViolations(host);
    cleanupWidgets();
  }
});

it("hands the banner chooser the same labels on a redraw, and new ones when the language changes", async () => {
  const { el } = await mountApp(stubApi("en-GB"));
  const english = bannerChooser(el)!.labels;
  el.requestUpdate();
  await el.updateComplete;
  expect(bannerChooser(el)!.labels).toBe(english);
  setLocale("es-ES");
  el.requestUpdate();
  await el.updateComplete;
  expect(bannerChooser(el)!.labels).not.toBe(english);
  expect(bannerChooser(el)!.labels.theme).toBe("Tema");
});
