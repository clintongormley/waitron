import { LitElement, html } from "lit";
import { page, userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LeaveController } from "@waitron/ui";
import {
  formMessageOf,
  mediaTestReference,
  mediaTestRendition,
  useMediaPresentations,
} from "@waitron/ui/src/test-helpers.js";
import {
  WAITRON_CHOICES,
  fixAll,
  normaliseChoices,
  type ThemeChoices,
} from "@waitron/ui-core/theme";
import { WAITRON_DEFAULTS, deriveTheme } from "@waitron/ui-core/theme/waitron";
import type { DashboardApi } from "../api/client.js";
import type { ThemeList, ThemeLogoPrint, ThemeView } from "../api/email-theme-api.js";
import { codeMessage } from "../i18n/codes.js";
import { en, es } from "../i18n/strings.js";
import { fill, setLocale, t } from "../i18n/t.js";
import {
  cleanupWidgets,
  computedColour,
  dialogClosed,
  dotOf,
  mountWidget,
  lookCardButton as button,
} from "../widgets/test-helpers.js";
import { TEXT_130_SHEET } from "@waitron/ui/test/venue-theme-fixture.js";
// Registers the media module's code messages, image.changed among them.
import "@waitron/dashboard-modules";
import type { ImageUpload } from "../widgets/image-upload.js";
import "./look-card.js";

type Card = HTMLElementTagNameMap["dashboard-look-card"];

const text = (node: Element | null | undefined) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const q = (el: Card, selector: string) => el.shadowRoot!.querySelector(selector);
const row = (el: Card, name: string) => text(q(el, `[data-test=saved-${name}]`));

function theme(id: string, name: string, choices: ThemeChoices | null): ThemeView {
  const derived = choices === null ? null : deriveTheme(choices);
  return {
    id,
    name,
    updatedAt: "2026-10-21T10:00:00.000Z",
    choices,
    light: derived?.light ?? null,
    dark: derived?.dark ?? null,
    warnings: derived?.warnings ?? [],
  };
}

const LUCIA: ThemeChoices = {
  brandColor: "#1e5b3a",
  brandFix: { dark: true },
  background: "tinted",
  corners: "round",
  logo: null,
  handSet: { light: {}, dark: {} },
  textScale: 100,
  text: {},
};
const lucia = theme("t-lucia", "Bar Lucy", LUCIA);
const DARK_OWN = theme("t-lucia", "Bar Lucy", {
  ...LUCIA,
  brandFix: {},
  handSet: { light: {}, dark: { primary: "#5fa77a" } },
});
const LIGHT_OWN = theme("t-own", "Own buttons", {
  ...WAITRON_CHOICES,
  handSet: { light: { primary: "#7a1f2b" }, dark: {} },
});
const inUse = (view: ThemeView): ThemeList => ({ themes: [view], inUse: view.id });

async function mount(list: ThemeList, canEdit = true, menus = false): Promise<Card> {
  const { el } = await mountWidget<Card>("dashboard-look-card", {
    api: {} as DashboardApi,
    list,
    canEdit,
    canOpen: (screen: string) => menus && screen === "menus",
  });
  return el;
}

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

describe("the read-only Look card", () => {
  it("shows Waitron's theme in use, with Edit for an editor", async () => {
    setLocale("en-GB");
    const el = await mount({ themes: [lucia], inUse: null }, true);
    const card = q(el, "section.settings-card")!;
    expect(text(card.querySelector("header > h2"))).toBe(t("appearance.look"));
    expect(card.querySelector("h2")!.id).toBe("look-card");
    expect(row(el, "theme")).toBe("Waitron");
    expect(row(el, "brand")).toBe("Waitron's");
    expect(row(el, "background")).toBe("Neutral");
    expect(row(el, "corners")).toBe("Standard");
    expect(text(q(el, "[data-test=edit]"))).toBe(t("action.edit"));
    expect(q(el, "[data-test=saved-warning]")).toBeNull();
    cleanupWidgets();
    const reader = await mount({ themes: [lucia], inUse: null }, false);
    expect(row(reader, "theme")).toBe("Waitron");
    expect(q(reader, "[data-test=edit]")).toBeNull();
  });

  it("lists the Look values in order and hides both unset hand-set rows", async () => {
    setLocale("en-GB");
    const el = await mount(inUse(lucia));
    const labels = [...el.shadowRoot!.querySelectorAll("dt")].map((dt) => text(dt));
    expect(labels).toEqual([
      "Theme in use",
      "Logo",
      "Brand colour",
      "Background",
      "Corners",
      "Text size",
    ]);
  });

  it.each([false, true])(
    "describes where the look shows and offers a Menus link with access (%s)",
    async (menus) => {
      setLocale("en-GB");
      const el = await mount(inUse(lucia), true, menus);
      const shows = q(el, "[data-test=look-shows-on]")!;
      expect(text(shows?.querySelector("h3"))).toBe("Shows on");
      expect([...shows.querySelectorAll("li")].map(text)).toEqual([
        "The dashboard",
        "Tills and handhelds",
        "Station screens",
        "Receipts and invoices: the logo",
      ]);
      expect(
        [...shows.querySelectorAll("li")].map((place) => [
          place.children.length,
          place.firstElementChild?.localName,
          (place.firstElementChild as (HTMLElement & { tone?: string }) | null)?.tone,
        ]),
      ).toEqual(Array(4).fill([1, "wt-lozenge", "neutral"]));
      expect(text(shows)).toContain("Each screen chooses Light, Dark or Device itself.");
      expect(text(shows.querySelector("[data-test=look-customer-menus]"))).toBe(
        "Customer menus have their own style." +
          (menus ? " Open a menu on Menus, go to Customer menu and choose Style." : ""),
      );
      const menusLink = shows.querySelector("a[href='/menus']");
      expect(menusLink?.textContent).toBe(menus ? "Menus" : undefined);
      const menuStyle = getComputedStyle(shows.querySelector("[data-test=look-customer-menus]")!);
      expect(menuStyle.fontSize).toBe(getComputedStyle(shows.querySelector("li")!).fontSize);
      if (menusLink) expect(getComputedStyle(menusLink).fontWeight).toBe("600");
    },
  );

  it.each([
    ["en-GB", "/help/en/appearance#look"],
    ["es-ES", "/help/es/appearance#look"],
  ] as const)("links to the Look guide with its icon in %s", async (locale, href) => {
    setLocale(locale);
    const el = await mount(inUse(lucia));
    const link = q(el, `a[href="${href}"]`)!;
    expect(link.textContent?.trim()).toBe(t("help.guide_link"));
    const icon = link.querySelector("wt-icon")!;
    await icon.updateComplete;
    const svg = icon.shadowRoot!.querySelector("svg")!;
    expect(svg).toBeInstanceOf(SVGElement);
    expect(getComputedStyle(svg).fill).toBe(getComputedStyle(link).color);
    const ring = svg.querySelector("path")!.getBBox();
    expect(
      (ring.width * svg.getBoundingClientRect().width) / svg.viewBox.baseVal.width,
    ).toBeCloseTo(20, 0);
    expect(getComputedStyle(link).fontWeight).toBe("600");
  });

  it("the saved card names the text set by hand", async () => {
    setLocale("en-GB");
    expect(q(await mount(inUse(lucia)), "[data-test=saved-text]")).toBeNull();
    cleanupWidgets();
    const set = theme("t-serif", "Serif", {
      ...LUCIA,
      text: { size: { sm: 10 }, family: "serif" },
    });
    const textOnly = await mount(inUse(set));
    expect(row(textOnly, "text")).toBe("Typeface, Small text");
    expect(q(textOnly, "[data-test=saved-hand]")).toBeNull();
    cleanupWidgets();
    setLocale("es-ES");
    expect(q(await mount(inUse(lucia)), "[data-test=saved-text]")).toBeNull();
    cleanupWidgets();
    expect(row(await mount(inUse(set)), "text")).toBe(
      `${es["appearance.text.family"]}, ${es["appearance.text.size.sm"]}`,
    );
  });

  it("the Text size row reads 100% (standard), or the step", async () => {
    // Read raw: `row` folds the no-break space Spanish puts before "%".
    const size = (el: Card) => q(el, "[data-test=saved-text-size]")?.textContent;
    setLocale("en-GB");
    expect(size(await mount(inUse(lucia)))).toBe("100% (standard)");
    cleanupWidgets();
    const larger = theme("t-large", "Large", { ...LUCIA, textScale: 120 });
    expect(size(await mount(inUse(larger)))).toBe("120%");
    cleanupWidgets();
    setLocale("es-ES");
    expect(size(await mount(inUse(lucia)))).toBe(
      es["appearance.text_size_standard"].replace("{size}", "100\u00a0%"),
    );
    cleanupWidgets();
    expect(size(await mount(inUse(larger)))).toBe("120\u00a0%");
  });

  it("shows Bar Lucy in use, its brand row naming the dark screens' shade with two chips", async () => {
    setLocale("en-GB");
    const el = await mount(inUse(lucia), true);
    expect(row(el, "theme")).toBe("Bar Lucy");
    expect(row(el, "brand")).toBe("Custom · #1e5b3a · dark screens #4a8562");
    const chips = [...el.shadowRoot!.querySelectorAll("[data-test=saved-brand] .chip")];
    expect(chips.map((chip) => chip.getAttribute("style"))).toEqual([
      "background:#1e5b3a",
      "background:#4a8562",
    ]);
    expect(chips.every((chip) => chip.getAttribute("aria-hidden") === "true")).toBe(true);
    expect(row(el, "background")).toBe("Tinted");
    expect(row(el, "corners")).toBe("Round");
    expect(text(q(el, "[data-test=edit]"))).toBe(t("action.edit"));
  });

  it("names a version's Main buttons set by hand in the brand row, one chip each", async () => {
    setLocale("en-GB");
    const chipsOf = (el: Card) =>
      [...el.shadowRoot!.querySelectorAll("[data-test=saved-brand] .chip")].map((chip) =>
        chip.getAttribute("style"),
      );
    const own = await mount(inUse(DARK_OWN));
    expect(row(own, "brand")).toBe("Custom · #1e5b3a · dark screens #5fa77a, set by hand");
    expect(chipsOf(own)).toEqual(["background:#1e5b3a", "background:#5fa77a"]);
    cleanupWidgets();
    const waitron = await mount(inUse(LIGHT_OWN));
    expect(row(waitron, "brand")).toBe("Waitron's · light screens #7a1f2b, set by hand");
    expect(chipsOf(waitron)).toEqual([
      `background:${WAITRON_DEFAULTS.light["--wt-color-primary"]}`,
      "background:#7a1f2b",
    ]);
    cleanupWidgets();
    setLocale("es-ES");
    const spanish = await mount(inUse(DARK_OWN));
    expect(row(spanish, "brand")).toBe(
      [
        es["appearance.brand_custom"].replace("{colour}", "#1e5b3a"),
        `${es["appearance.saved_fix_dark"]} ${es["appearance.saved_hand"].replace("{colour}", "#5fa77a")}`,
      ].join(" · "),
    );
  });

  it("offers no Edit to a session that cannot change the look", async () => {
    const el = await mount(inUse(lucia), false);
    expect(row(el, "theme")).toBe("Bar Lucy");
    expect(q(el, "[data-test=edit]")).toBeNull();
  });

  it("names the light screens' shade when the light fix is taken", async () => {
    setLocale("en-GB");
    const lemon = theme("t-lemon", "Lemon Cafe", {
      ...WAITRON_CHOICES,
      brandColor: "#f2d300",
      brandFix: { light: true },
    });
    const shade = lemon.light!["--wt-color-primary"];
    const el = await mount(inUse(lemon));
    expect(row(el, "brand")).toBe(`Custom · #f2d300 · light screens ${shade}`);
  });

  it("shows a palette colour with no Custom", async () => {
    setLocale("en-GB");
    const el = await mount(
      inUse(theme("t-red", "Red", { ...WAITRON_CHOICES, brandColor: "#b12525" })),
    );
    expect(row(el, "brand")).toBe("#b12525");
  });

  it("shows a warning saved anyway as a line beside a warning icon", async () => {
    setLocale("en-GB");
    const lemon = theme("t-lemon", "Lemon Cafe", { ...WAITRON_CHOICES, brandColor: "#f2d300" });
    expect(lemon.warnings.length).toBeGreaterThan(0);
    const el = await mount(inUse(lemon));
    const lines = [...el.shadowRoot!.querySelectorAll("[data-test=saved-warning]")];
    expect(lines.map((line) => text(line))).toEqual([
      "Buttons in the brand colour are hard to see on light screens.",
    ]);
    expect(lines[0]!.querySelector("wt-icon")?.getAttribute("name")).toBe("warning");
  });

  it("words a saved warning in Spanish", async () => {
    setLocale("es-ES");
    const lemon = theme("t-lemon", "Lemon Cafe", { ...WAITRON_CHOICES, brandColor: "#f2d300" });
    const el = await mount(inUse(lemon));
    expect(text(q(el, "[data-test=saved-warning]"))).toBe(es["appearance.saved_brand_light"]);
  });

  it("shows no warning line for a theme saved with none", async () => {
    const lemon = theme("t-lemon", "Lemon Cafe", { ...WAITRON_CHOICES, brandColor: "#f2d300" });
    const el = await mount(inUse({ ...lemon, warnings: [] }));
    expect(q(el, "[data-test=saved-warning]")).toBeNull();
  });

  it("shows an unreadable theme's name and Waitron's values", async () => {
    setLocale("en-GB");
    const el = await mount(inUse(theme("t-broken", "Old", null)));
    expect(row(el, "theme")).toBe("Old");
    expect(row(el, "brand")).toBe("Waitron's");
    expect(row(el, "background")).toBe("Neutral");
    expect(row(el, "corners")).toBe("Standard");
    expect(q(el, "[data-test=saved-hand]")).toBeNull();
  });

  it("names colours set by hand, light before dark, each in the theme colours' order", async () => {
    setLocale("en-GB");
    expect(q(await mount(inUse(lucia)), "[data-test=saved-hand]")).toBeNull();
    cleanupWidgets();
    const hand = theme("t-hand", "By hand", {
      ...WAITRON_CHOICES,
      handSet: { dark: { bg: "#101010" }, light: { text: "#6a6a6a", bg: "#f8f1e1" } },
    });
    const coloursOnly = await mount(inUse(hand));
    expect(row(coloursOnly, "hand")).toBe("Page (light), Text (light), Page (dark)");
    expect(q(coloursOnly, "[data-test=saved-text]")).toBeNull();
    cleanupWidgets();
    setLocale("es-ES");
    const item = (name: string, mode: string) =>
      es["appearance.hand_item"].replace("{name}", name).replace("{mode}", mode);
    const page = es["appearance.colour.bg"];
    const light = es["appearance.mode.light"];
    expect(row(await mount(inUse(hand)), "hand")).toBe(
      [
        item(page, light),
        item(es["appearance.colour.text"], light),
        item(page, es["appearance.mode.dark"]),
      ].join(", "),
    );
  });
});

describe("the saved card's Logo row", () => {
  useMediaPresentations();
  const L = mediaTestReference("lucia.png");
  const D = mediaTestReference("lucia-dark.png");
  const display = (reference: string) =>
    `/media/renditions/v1/${reference}/display/7500-2500-200.webp`;
  const withLogo = (logo: ThemeChoices["logo"]) =>
    inUse(theme("t-lucia", "Bar Lucy", { ...LUCIA, logo }));
  const logoOf = (el: Card) =>
    q(el, "[data-test=saved-logo] wt-venue-logo") as HTMLElementTagNameMap["wt-venue-logo"] | null;
  const label = (el: Card) => text(q(el, "[data-test=saved-logo]")?.previousElementSibling);

  it.each(["en-GB", "es-ES"] as const)("lists Logo second: None (%s)", async (locale) => {
    setLocale(locale);
    const el = await mount(inUse(lucia));
    expect(text(el.shadowRoot!.querySelectorAll("dt")[1])).toBe(t("appearance.logo"));
    expect(label(el)).toBe(t("appearance.logo"));
    expect(row(el, "logo")).toBe(t("appearance.none"));
    expect(logoOf(el)).toBeNull();
  });

  it.each(["en-GB", "es-ES"] as const)(
    "lists Logo second: the image, and 'Dark screens: on a light plate' (%s)",
    async (locale) => {
      setLocale(locale);
      const el = await mount(withLogo({ light: L }));
      expect(label(el)).toBe(t("appearance.logo"));
      expect(row(el, "logo")).toBe((locale === "es-ES" ? es : en)["appearance.logo_dark_plate"]);
      const logo = logoOf(el)!;
      expect(logo.size).toBe("banner");
      expect(logo.alt).toBe("");
      await expect.poll(() => logo.getAttribute("light")).toBe(display(L));
      expect(logo.hasAttribute("dark")).toBe(false);
    },
  );

  it.each(["en-GB", "es-ES"] as const)(
    "lists Logo second: the image, and 'Dark screens: own version' (%s)",
    async (locale) => {
      setLocale(locale);
      const el = await mount(withLogo({ light: L, dark: D }));
      expect(row(el, "logo")).toBe((locale === "es-ES" ? es : en)["appearance.logo_dark_own"]);
      const logo = logoOf(el)!;
      await expect.poll(() => logo.getAttribute("light")).toBe(display(L));
      await expect.poll(() => logo.getAttribute("dark")).toBe(display(D));
    },
  );

  it("draws the Dark screens line in the muted text colour", async () => {
    setLocale("en-GB");
    const el = await mount(withLogo({ light: L }));
    const line = q(el, "[data-test=saved-logo] .logo-note")!;
    expect(text(line)).toBe(t("appearance.logo_dark_plate"));
    const muted = computedColour(el.shadowRoot!, "var(--wt-color-text-muted)");
    expect(getComputedStyle(line).color).toBe(muted);
    expect(getComputedStyle(q(el, "[data-test=saved-theme]")!).color).not.toBe(muted);
  });

  it("a saved logo the library no longer resolves still reads its Dark screens line", async () => {
    setLocale("en-GB");
    const asked = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response(JSON.stringify({ images: {} })));
    const el = await mount(withLogo({ light: L }));
    await expect.poll(() => asked.mock.calls.length).toBeGreaterThan(0);
    await Promise.all(asked.mock.results.map((result) => result.value));
    await new Promise((resolve) => setTimeout(resolve, 50));
    const logo = logoOf(el)!;
    await logo.updateComplete;
    expect(logo.hasAttribute("light")).toBe(false);
    expect(logo.shadowRoot!.querySelector("img")).toBeNull();
    expect(row(el, "logo")).toBe(t("appearance.logo_dark_plate"));
  });

  /** A 3:1 logo, loaded before anything is measured: the logo's box is sized by it. */
  async function loadedLogo(el: Card) {
    const logo = logoOf(el)!;
    await expect.poll(() => logo.getAttribute("light")).toBe(display(L));
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 400;
    canvas.getContext("2d")!.fillRect(0, 0, 1200, 400);
    const loaded = new Promise((resolve) =>
      logo.addEventListener("wt-logo-load", resolve, { once: true }),
    );
    logo.setAttribute("light", canvas.toDataURL("image/png"));
    await loaded;
    await logo.updateComplete;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    return logo;
  }

  /** The note's line boxes, read from its words rather than its element. */
  function noteLines(el: Card): DOMRect[] {
    const range = document.createRange();
    range.selectNodeContents(q(el, "[data-test=saved-logo] .logo-note")!);
    return [...range.getClientRects()].filter((rect) => rect.width > 0);
  }

  async function atViewport(width: number, run: () => Promise<void>): Promise<void> {
    const before = { width: innerWidth, height: innerHeight };
    await page.viewport(width, 900);
    try {
      await run();
    } finally {
      await page.viewport(before.width, before.height);
    }
  }

  // 308 px stands for a narrow card, where the note may not fit beside the logo.
  it.each([
    ["en-GB", 390],
    ["en-GB", 308],
    ["es-ES", 390],
    ["es-ES", 308],
  ] as const)(
    "on a 390 px screen, in %s, in a %i px card, sets 'Dark screens: on a light plate' wholly beside the logo or wholly under it",
    async (locale, cardWidth) => {
      setLocale(locale);
      await atViewport(390, async () => {
        const el = await mount(withLogo({ light: L }));
        el.parentElement!.style.width = `${cardWidth}px`;
        const logo = (await loadedLogo(el)).getBoundingClientRect();
        expect(text(q(el, "[data-test=saved-logo] .logo-note"))).toBe(
          (locale === "es-ES" ? es : en)["appearance.logo_dark_plate"],
        );
        const lines = noteLines(el);
        expect(lines.length).toBeGreaterThan(0);
        const beside = lines.every((line) => line.left >= logo.right - 0.5);
        const under = lines.every((line) => line.top >= logo.bottom - 0.5);
        expect(
          beside || under,
          lines.map((line) => `${line.left},${line.top}`).join(" ") +
            ` logo ${logo.right},${logo.bottom}`,
        ).toBe(true);
      });
    },
  );

  it.each(["en-GB", "es-ES"] as const)(
    "on a wide screen, in %s, sets the note on one line beside the logo, as the banner mock-up does",
    async (locale) => {
      setLocale(locale);
      await atViewport(1280, async () => {
        const el = await mount(withLogo({ light: L }));
        const logo = (await loadedLogo(el)).getBoundingClientRect();
        const lines = noteLines(el);
        expect(new Set(lines.map((line) => Math.round(line.top))).size).toBe(1);
        expect(lines[0]!.left).toBeGreaterThanOrEqual(logo.right);
        expect(lines[0]!.top).toBeLessThan(logo.bottom);
        expect(lines[0]!.bottom).toBeGreaterThan(logo.top);
      });
    },
  );
});

type Choices = ThemeChoices;
const blackPrint = (image: string): ThemeLogoPrint => ({
  address: mediaTestRendition(image, "display"),
  papers: {
    "80mm": {
      paperDots: 504,
      picture: { widthDots: 16, heightDots: 1, data: "8A8=" },
      blackDots: 8,
    },
    "58mm": {
      paperDots: 360,
      picture: { widthDots: 8, heightDots: 1, data: "8A==" },
      blackDots: 4,
    },
  },
});
const saved = (id: string, name: string, choices: Choices) => theme(id, name, choices);

function editRig(list: ThemeList) {
  const saveTheme = vi.fn(async (id: string, choices: Choices) => {
    const name = list.themes.find((view) => view.id === id)?.name ?? id;
    return saved(id, name, choices);
  });
  const imageLibraryRequest = vi.fn();
  const getThemeLogoPrint = vi.fn(async (image: string) => blackPrint(image));
  return {
    api: { saveTheme, imageLibraryRequest, getThemeLogoPrint } as unknown as DashboardApi & {
      saveTheme: typeof saveTheme;
      getThemeLogoPrint: typeof getThemeLogoPrint;
    },
  };
}

async function mountEditing(list: ThemeList) {
  const rig = editRig(list);
  const { el } = await mountWidget<Card>("dashboard-look-card", {
    api: rig.api,
    list,
    canEdit: true,
  });
  await userEvent.click(q(el, "[data-test=edit]")!);
  await el.updateComplete;
  return { el, saveTheme: rig.api.saveTheme, getThemeLogoPrint: rig.api.getThemeLogoPrint };
}

const segmented = (el: Card, name: string) =>
  q(el, `wt-segmented-control[name=${name}]`) as HTMLElementTagNameMap["wt-segmented-control"];
const codeField = (el: Card) =>
  q(el, "wt-input[name=brandColor]") as HTMLElementTagNameMap["wt-input"];
const preview = (el: Card) =>
  q(el, "dashboard-theme-preview") as HTMLElementTagNameMap["dashboard-theme-preview"];
const bottom = async (el: Card) =>
  (
    await formMessageOf(q(el, "wt-form-actions") as HTMLElementTagNameMap["wt-form-actions"])
  )?.textContent?.trim() ?? "";

async function chooseSegment(el: Card, name: string, label: string) {
  const control = segmented(el, name);
  const choice = [...control.shadowRoot!.querySelectorAll("button")].find(
    (b) => text(b) === label,
  )!;
  await userEvent.click(choice);
  await el.updateComplete;
}

async function typeInCode(el: Card, value: string) {
  const inner = codeField(el).shadowRoot!.querySelector("input")!;
  await page.elementLocator(inner).fill(value);
  await el.updateComplete;
}

describe("editing the Look card in place", () => {
  it("Edit opens the card in place with Save quiet and disabled, a saved fix included", async () => {
    setLocale("en-GB");
    const { el } = await mountEditing(inUse(lucia));
    expect(q(el, "section.settings-card")!.hasAttribute("data-editing")).toBe(true);
    expect(q(el, "[data-test=edit]")).toBeNull();
    expect(text(q(el, "[data-test=editing-line]"))).toBe(
      "Theme in use: Bar Lucy. Saving changes every screen and updates the logo on the next receipt unless the department uses its own.",
    );
    expect(button(el, "save").variant).toBe("secondary");
    expect(button(el, "save").disabled).toBe(true);
    expect(button(el, "use-waitron").disabled).toBe(false);
    expect(segmented(el, "background").value).toBe("tinted");
    expect(segmented(el, "corners").value).toBe("round");
    expect(codeField(el).value).toBe("#1e5b3a");
  });

  it("picking away and back to the saved colour keeps its fix, and Save goes quiet again", async () => {
    const { el } = await mountEditing(inUse(lucia));
    await userEvent.click(q(el, 'button.swatch[data-color="#b12525"]')!);
    await el.updateComplete;
    expect(button(el, "save").disabled).toBe(false);
    await typeInCode(el, "#1E5B3A");
    expect(button(el, "save").variant).toBe("secondary");
    expect(button(el, "save").disabled).toBe(true);
    expect(preview(el).theme.dark["--wt-color-primary"]).toBe(lucia.dark!["--wt-color-primary"]);
  });

  it("every change repaints the preview and nothing else", async () => {
    const { el } = await mountEditing(inUse(lucia));
    const before = getComputedStyle(el).getPropertyValue("--wt-color-primary");
    await userEvent.click(q(el, 'button.swatch[data-color="#b12525"]')!);
    await el.updateComplete;
    expect(preview(el).theme.light["--wt-color-primary"]).toBe("#b12525");
    expect(getComputedStyle(el).getPropertyValue("--wt-color-primary")).toBe(before);
    expect(button(el, "save").variant).toBe("primary");
    expect(button(el, "save").disabled).toBe(false);
  });

  it("Save sends the whole draft and closes the editor", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await mountEditing(inUse(lucia));
    const heard = vi.fn();
    el.addEventListener("themes-changed", (event) => heard((event as CustomEvent).detail.theme));
    await chooseSegment(el, "background", "Neutral");
    await userEvent.click(button(el, "save"));
    await expect
      .poll(() => q(el, "section.settings-card")!.hasAttribute("data-editing"))
      .toBe(false);
    expect(saveTheme).toHaveBeenCalledTimes(1);
    expect(saveTheme).toHaveBeenCalledWith("t-lucia", {
      brandColor: "#1e5b3a",
      brandFix: { dark: true },
      background: "neutral",
      corners: "round",
      logo: null,
      handSet: { light: {}, dark: {} },
      textScale: 100,
      text: {},
    });
    expect(q(el, "[data-test=saved-theme]")).not.toBeNull();
    expect(heard).toHaveBeenCalledTimes(1);
    expect(heard.mock.calls[0]![0]).toEqual(await saveTheme.mock.results[0]!.value);
  });

  it("a hand-set colour stored through the API is sent back unchanged", async () => {
    setLocale("en-GB");
    const handSet = { light: { bg: "#f8f1e1" }, dark: {} };
    const stored = theme("t-lucia", "Bar Lucy", { ...LUCIA, handSet });
    const { el, saveTheme } = await mountEditing(inUse(stored));
    await chooseSegment(el, "corners", "Square");
    await userEvent.click(button(el, "save"));
    await expect.poll(() => saveTheme.mock.calls.length).toBe(1);
    expect(saveTheme.mock.calls[0]![1].handSet).toEqual(handSet);
    expect(saveTheme.mock.calls[0]![1].corners).toBe("square");
  });

  it("a bad code is explained after the first Save, and blocks only its own field", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await mountEditing(inUse(lucia));
    await typeInCode(el, "#12");
    expect(codeField(el).error).toBe("");
    expect(button(el, "save").disabled).toBe(false);
    await userEvent.click(button(el, "save"));
    await el.updateComplete;
    expect(saveTheme).not.toHaveBeenCalled();
    expect(codeField(el).error).toBe(
      "A colour code is # and six characters from 0–9 and a–f, like #b12525. Or pick a colour above.",
    );
    expect(await bottom(el)).toBe(t("form.fix_fields"));
    expect(button(el, "save").disabled).toBe(true);
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(codeField(el));
    await typeInCode(el, "#123456");
    expect(codeField(el).error).toBe("");
    expect(await bottom(el)).toBe("");
    expect(button(el, "save").disabled).toBe(false);
  });

  it("a refusal naming brandColor lands under the field and never disables Save", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await mountEditing(inUse(lucia));
    await chooseSegment(el, "corners", "Square");
    saveTheme.mockRejectedValueOnce({
      code: "theme.invalid",
      params: { field: "brandColor", reason: "bad_value" },
    });
    await userEvent.click(button(el, "save"));
    await expect
      .poll(() => codeField(el).error)
      .toBe(
        "A colour code is # and six characters from 0–9 and a–f, like #b12525. Or pick a colour above.",
      );
    expect(await bottom(el)).toBe(t("form.fix_fields"));
    expect(button(el, "save").disabled).toBe(false);
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(codeField(el));
    for (const refusal of [
      { code: "theme.not_found" },
      { code: "theme.invalid", params: { field: "brandFix.light", reason: "fix_with_hand_set" } },
    ]) {
      saveTheme.mockRejectedValueOnce(refusal);
      await userEvent.click(button(el, "save"));
      await expect.poll(() => bottom(el)).toBe(codeMessage(refusal.code));
      expect(codeField(el).error).toBe("");
      expect(segmented(el, "corners").error).toBe("");
      expect(button(el, "save").disabled).toBe(false);
    }
    expect(saveTheme).toHaveBeenCalledTimes(3);
  });

  it("losing the right to edit closes the editor without a write", async () => {
    setLocale("en-GB");
    const rig = editRig(inUse(lucia));
    const { el: host } = await mountWidget<LookLeaveHost>("look-card-leave-host", {
      api: rig.api,
      list: inUse(lucia),
    });
    const el = host.shadowRoot!.querySelector("dashboard-look-card")!;
    await el.updateComplete;
    await userEvent.click(q(el, "[data-test=edit]")!);
    await el.updateComplete;
    await chooseSegment(el, "corners", "Square");
    expect(button(el, "save").disabled).toBe(false);
    host.canEdit = false;
    await host.updateComplete;
    await el.updateComplete;
    expect(q(el, "section.settings-card")!.hasAttribute("data-editing")).toBe(false);
    expect(q(el, "[data-test=edit]")).toBeNull();
    expect(row(el, "corners")).toBe("Round");
    expect(rig.api.saveTheme).not.toHaveBeenCalled();
    await host.updateComplete;
    expect(host.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
    const leaving = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(false);
  });

  it("Use Waitron's look changes the draft only, and Cancel undoes it", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await mountEditing(inUse(lucia));
    expect(button(el, "use-waitron").variant).toBe("secondary");
    await userEvent.click(button(el, "use-waitron"));
    await el.updateComplete;
    const waitrons = q(el, 'button.swatch.none[role="radio"]')!;
    expect(waitrons.getAttribute("aria-checked")).toBe("true");
    expect(text(waitrons)).toBe("Waitron's");
    expect(waitrons.querySelector(".chip")!.getAttribute("style")).toBe("background:#007392");
    expect(segmented(el, "background").value).toBe("neutral");
    expect(segmented(el, "corners").value).toBe("standard");
    expect(codeField(el).value).toBe("");
    expect(button(el, "use-waitron").disabled).toBe(true);
    expect(button(el, "use-waitron").variant).toBe("secondary");
    expect(button(el, "save").disabled).toBe(false);
    expect(saveTheme).not.toHaveBeenCalled();
    await userEvent.click(button(el, "cancel"));
    await el.updateComplete;
    expect(q(el, "section.settings-card")!.hasAttribute("data-editing")).toBe(false);
    expect(saveTheme).not.toHaveBeenCalled();
    expect(row(el, "theme")).toBe("Bar Lucy");
    expect(row(el, "brand")).toBe("Custom · #1e5b3a · dark screens #4a8562");
    expect(row(el, "background")).toBe("Tinted");
    expect(row(el, "corners")).toBe("Round");
  });

  it("Use Waitron's look is offered on a theme holding text set by hand, and makes Save actionable", async () => {
    setLocale("en-GB");
    const stored = theme("t-small", "Small text", {
      ...WAITRON_CHOICES,
      text: { size: { sm: 10 } },
    });
    const { el, saveTheme } = await mountEditing(inUse(stored));
    expect(button(el, "save").disabled).toBe(true);
    expect(button(el, "use-waitron").disabled).toBe(false);
    await userEvent.click(button(el, "use-waitron"));
    await el.updateComplete;
    expect(button(el, "save").disabled).toBe(false);
    expect(button(el, "save").variant).toBe("primary");
    await userEvent.click(button(el, "save"));
    await expect.poll(() => saveTheme.mock.calls.length).toBe(1);
    expect(saveTheme.mock.calls[0]![1].text).toEqual({});
  });

  it("lays the editor out by the card's own width, so a 700px card squashes no preview panel", async () => {
    const { innerWidth: width, innerHeight: height } = window;
    await page.viewport(1024, 800);
    try {
      const { el } = await mountEditing(inUse(lucia));
      el.parentElement!.style.width = "700px";
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const panels = [...preview(el).shadowRoot!.querySelectorAll<HTMLElement>(".panel")].filter(
        (panel) => panel.getClientRects().length > 0,
      );
      expect(panels).toHaveLength(1);
      expect(panels[0]!.scrollWidth).toBeLessThanOrEqual(panels[0]!.clientWidth);
      const choices = q(el, ".choices") as HTMLElement;
      expect(choices.scrollWidth).toBeLessThanOrEqual(choices.clientWidth);
      expect(preview(el).getBoundingClientRect().bottom).toBeLessThanOrEqual(
        choices.getBoundingClientRect().top,
      );
    } finally {
      await page.viewport(width, height);
    }
  });

  it("an unreadable theme opens on Waitron's choices", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await mountEditing(inUse(theme("t-broken", "Old", null)));
    expect(button(el, "save").variant).toBe("secondary");
    expect(button(el, "save").disabled).toBe(true);
    expect(button(el, "use-waitron").disabled).toBe(true);
    await userEvent.click(q(el, 'button.swatch[data-color="#b12525"]')!);
    await el.updateComplete;
    await userEvent.click(button(el, "save"));
    await expect.poll(() => dialogOf(el).open).toBe(true);
    await userEvent.click(dialogButton(el, "save-anyway")!);
    await expect.poll(() => saveTheme.mock.calls.length).toBe(1);
    expect(saveTheme).toHaveBeenCalledWith("t-broken", {
      ...WAITRON_CHOICES,
      brandColor: "#b12525",
    });
  });
});

describe("the logo in the editor", () => {
  useMediaPresentations();
  const L = mediaTestReference("lucia.png");
  const D = mediaTestReference("lucia-dark.png");
  const NEW = mediaTestReference("new.png");
  const withLogo = (logo: ThemeChoices["logo"], choices: ThemeChoices = LUCIA) =>
    theme("t-lucia", "Bar Lucy", { ...choices, logo });
  const field = (el: Card) =>
    q(el, "dashboard-theme-logo-field") as HTMLElementTagNameMap["dashboard-theme-logo-field"];
  const upload = (el: Card, which: "light" | "dark") =>
    field(el).shadowRoot!.querySelector<ImageUpload>(
      `dashboard-image-upload[name="logo.${which}"]`,
    )!;
  const errorTexts = (el: Card) =>
    [...field(el).shadowRoot!.querySelectorAll("p.error")].map((p) => text(p));
  async function pick(el: Card, which: "light" | "dark", image: string | null) {
    upload(el, which).dispatchEvent(
      new CustomEvent("image-changed", { detail: { image }, bubbles: true, composed: true }),
    );
    await el.updateComplete;
    await field(el).updateComplete;
  }
  async function reopen(el: Card) {
    await userEvent.click(button(el, "cancel"));
    await el.updateComplete;
    expect(q(el, "section.settings-card")!.hasAttribute("data-editing")).toBe(false);
    await userEvent.click(q(el, "[data-test=edit]")!);
    await el.updateComplete;
  }

  it("the editor's preview shows the draft's logo and the legal name", async () => {
    setLocale("en-GB");
    const rig = editRig(inUse(lucia));
    const { el } = await mountWidget<Card>("dashboard-look-card", {
      api: rig.api,
      list: inUse(lucia),
      canEdit: true,
      legalName: "BAR LUCY LTD.",
    });
    await userEvent.click(q(el, "[data-test=edit]")!);
    await el.updateComplete;
    expect(preview(el).logo).toBeNull();
    expect(preview(el).legalName).toBe("BAR LUCY LTD.");
    await pick(el, "light", L);
    expect(preview(el).logo).toEqual({ light: L });
    expect(preview(el).logo).toBe(field(el).logo);
    await pick(el, "dark", D);
    expect(preview(el).logo).toEqual({ light: L, dark: D });
  });

  it("the Logo field comes first in the editor", async () => {
    setLocale("en-GB");
    const { el } = await mountEditing(inUse(withLogo({ light: L, dark: D })));
    const first = q(el, ".choices")!.firstElementChild!;
    expect(first.localName).toBe("dashboard-theme-logo-field");
    expect(field(el).logo).toEqual({ light: L, dark: D });
    expect(field(el).draftParent).toBe(el);
    expect(field(el).busy).toBe(false);
    expect(field(el).errors).toEqual({});
  });

  it("draws Logo like Brand colour, and the dark-screens legend smaller", async () => {
    setLocale("en-GB");
    const { el } = await mountEditing(inUse(withLogo({ light: L })));
    const style = (node: Element) => getComputedStyle(node);
    const logo = style(field(el).shadowRoot!.querySelector("fieldset > legend")!);
    const brand = style(q(el, "fieldset.color > legend")!);
    expect(logo.fontWeight).toBe(brand.fontWeight);
    expect(logo.fontSize).toBe(brand.fontSize);
    const dark = style(field(el).shadowRoot!.querySelector("fieldset.dark > legend")!);
    expect(parseFloat(dark.fontSize)).toBeLessThan(parseFloat(logo.fontSize));
  });

  it("picking a logo enables Save and saves it", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await mountEditing(inUse(lucia));
    expect(field(el).logo).toBeNull();
    await pick(el, "light", L);
    expect(field(el).logo).toEqual({ light: L });
    expect(button(el, "save").variant).toBe("primary");
    expect(button(el, "save").disabled).toBe(false);
    await userEvent.click(button(el, "save"));
    await expect.poll(() => saveTheme.mock.calls.length).toBe(1);
    expect(saveTheme.mock.calls[0]![0]).toBe("t-lucia");
    expect(saveTheme.mock.calls[0]![1].logo).toEqual({ light: L });
  });

  it("Remove on the main image clears the dark one, and Cancel brings both back", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await mountEditing(inUse(withLogo({ light: L, dark: D })));
    await pick(el, "light", null);
    expect(field(el).logo).toBeNull();
    expect(button(el, "save").disabled).toBe(false);
    await reopen(el);
    expect(field(el).logo).toEqual({ light: L, dark: D });
    expect(saveTheme).not.toHaveBeenCalled();
  });

  it("Use Waitron's look removes the logo and Cancel undoes it", async () => {
    setLocale("en-GB");
    const { el } = await mountEditing(inUse(withLogo({ light: L }, WAITRON_CHOICES)));
    expect(button(el, "use-waitron").disabled).toBe(false);
    expect(button(el, "save").disabled).toBe(true);
    await userEvent.click(button(el, "use-waitron"));
    await el.updateComplete;
    expect(field(el).logo).toBeNull();
    expect(button(el, "use-waitron").disabled).toBe(true);
    expect(button(el, "save").disabled).toBe(false);
    await reopen(el);
    expect(field(el).logo).toEqual({ light: L });
  });

  it("the Logo field is busy while a save is in flight", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await mountEditing(inUse(lucia));
    await pick(el, "light", L);
    let answer!: () => void;
    saveTheme.mockImplementationOnce(
      (id, choices) =>
        new Promise((resolve) => {
          answer = () => resolve(saved(id, "Bar Lucy", choices));
        }),
    );
    expect(field(el).busy).toBe(false);
    await userEvent.click(button(el, "save"));
    await expect.poll(() => saveTheme.mock.calls.length).toBe(1);
    await el.updateComplete;
    expect(field(el).busy).toBe(true);
    answer();
    await expect
      .poll(() => q(el, "section.settings-card")!.hasAttribute("data-editing"))
      .toBe(false);
  });

  it("a refused logo is explained under its field and Save stays enabled", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await mountEditing(inUse(withLogo({ light: L, dark: D })));
    await chooseSegment(el, "corners", "Square");
    saveTheme.mockRejectedValueOnce({
      code: "theme.invalid",
      params: { field: "logo.light", reason: "image_not_found" },
    });
    await userEvent.click(button(el, "save"));
    await expect.poll(() => field(el).errors).toEqual({ light: t("appearance.logo_not_found") });
    await field(el).updateComplete;
    expect(errorTexts(el)).toEqual([t("appearance.logo_not_found")]);
    expect(upload(el, "light").invalid).toBe(true);
    expect(upload(el, "dark").invalid).toBe(false);
    expect(await bottom(el)).toBe(t("form.fix_fields"));
    expect(button(el, "save").disabled).toBe(false);
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(field(el));
    expect(field(el).shadowRoot!.activeElement).toBe(upload(el, "light"));

    saveTheme.mockRejectedValueOnce({
      code: "theme.invalid",
      params: { field: "logo.dark", reason: "dark_without_light" },
    });
    await userEvent.click(button(el, "save"));
    await expect
      .poll(() => field(el).errors)
      .toEqual({ dark: t("appearance.logo_dark_without_light") });
    await field(el).updateComplete;
    expect(errorTexts(el)).toEqual([t("appearance.logo_dark_without_light")]);
    expect(upload(el, "dark").invalid).toBe(true);
    expect(await bottom(el)).toBe(t("form.fix_fields"));
    expect(button(el, "save").disabled).toBe(false);
    await expect.poll(() => field(el).shadowRoot!.activeElement).toBe(upload(el, "dark"));

    await pick(el, "dark", NEW);
    expect(field(el).errors).toEqual({});
    expect(await bottom(el)).toBe("");
    expect(saveTheme).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["logo.light", "bad_value"],
    ["logo.light", "missing"],
    ["logo.dark", "bad_value"],
  ] as const)(
    "a %s refusal for %s is the code's message at the bottom, with no field marked",
    async (name, reason) => {
      setLocale("en-GB");
      const { el, saveTheme } = await mountEditing(inUse(withLogo({ light: L, dark: D })));
      await chooseSegment(el, "corners", "Square");
      saveTheme.mockRejectedValueOnce({ code: "theme.invalid", params: { field: name, reason } });
      await userEvent.click(button(el, "save"));
      await expect.poll(() => bottom(el)).toBe(codeMessage("theme.invalid"));
      await field(el).updateComplete;
      expect(field(el).errors).toEqual({});
      expect(errorTexts(el)).toEqual([]);
      expect(upload(el, "light").invalid).toBe(false);
      expect(upload(el, "dark").invalid).toBe(false);
      expect(button(el, "save").disabled).toBe(false);
    },
  );

  it("a refused save clears an earlier logo refusal before showing its own", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await mountEditing(inUse(withLogo({ light: L })));
    await chooseSegment(el, "corners", "Square");
    saveTheme.mockRejectedValueOnce({
      code: "theme.invalid",
      params: { field: "logo.light", reason: "image_not_found" },
    });
    await userEvent.click(button(el, "save"));
    await expect.poll(() => field(el).errors).toEqual({ light: t("appearance.logo_not_found") });
    saveTheme.mockRejectedValueOnce({ code: "theme.not_found" });
    await userEvent.click(button(el, "save"));
    await expect.poll(() => bottom(el)).toBe(codeMessage("theme.not_found"));
    expect(field(el).errors).toEqual({});
  });

  it("Use Waitron's look clears a logo refusal with the logo", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await mountEditing(inUse(withLogo({ light: L })));
    await chooseSegment(el, "corners", "Square");
    saveTheme.mockRejectedValueOnce({
      code: "theme.invalid",
      params: { field: "logo.light", reason: "image_not_found" },
    });
    await userEvent.click(button(el, "save"));
    await expect.poll(() => field(el).errors).toEqual({ light: t("appearance.logo_not_found") });
    await userEvent.click(button(el, "use-waitron"));
    await el.updateComplete;
    expect(field(el).logo).toBeNull();
    expect(field(el).errors).toEqual({});
    expect(await bottom(el)).toBe("");
  });

  it("a logo refusal is gone when the editor opens again", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await mountEditing(inUse(withLogo({ light: L })));
    await chooseSegment(el, "corners", "Square");
    saveTheme.mockRejectedValueOnce({
      code: "theme.invalid",
      params: { field: "logo.light", reason: "image_not_found" },
    });
    await userEvent.click(button(el, "save"));
    await expect.poll(() => field(el).errors).toEqual({ light: t("appearance.logo_not_found") });
    await reopen(el);
    expect(field(el).errors).toEqual({});
    expect(await bottom(el)).toBe("");
  });

  it.each(["en-GB", "es-ES"] as const)(
    "a changed image is a bottom message, with no field marked (%s)",
    async (locale) => {
      setLocale(locale);
      const { el, saveTheme } = await mountEditing(inUse(lucia));
      await pick(el, "light", L);
      saveTheme.mockRejectedValueOnce({ code: "image.changed", params: { imageId: "x" } });
      await userEvent.click(button(el, "save"));
      const english = "This photo has changed. Reload it before saving again.";
      const expected = locale === "en-GB" ? english : codeMessage("image.changed");
      expect(codeMessage("image.changed")).not.toBe(codeMessage("no.such_code"));
      expect(expected !== english).toBe(locale === "es-ES");
      await expect.poll(() => bottom(el)).toBe(expected);
      expect(field(el).errors).toEqual({});
      expect(upload(el, "light").invalid).toBe(false);
      expect(button(el, "save").disabled).toBe(false);
    },
  );
  describe("how the logo prints", () => {
    const printed = (el: Card) => field(el).shadowRoot!.querySelector("dashboard-theme-logo-print");
    const figure = (el: Card) =>
      printed(el)?.shadowRoot?.querySelector<HTMLElement>("[data-test=logo-print]") ?? null;

    it("opening the editor on a theme with a logo asks once how it prints, and Save stays quiet", async () => {
      setLocale("en-GB");
      const { el, getThemeLogoPrint } = await mountEditing(inUse(withLogo({ light: L, dark: D })));
      await expect.poll(() => figure(el)?.getAttribute("aria-busy")).toBe("false");
      expect(getThemeLogoPrint.mock.calls).toEqual([[L]]);
      expect(button(el, "save").variant).toBe("secondary");
      expect(button(el, "save").disabled).toBe(true);
    });

    it("a dark image picked asks nothing more", async () => {
      setLocale("en-GB");
      const { el, getThemeLogoPrint } = await mountEditing(inUse(withLogo({ light: L })));
      await expect.poll(() => figure(el)?.getAttribute("aria-busy")).toBe("false");
      await pick(el, "dark", D);
      await printed(el)!.updateComplete;
      expect(printed(el)!.image).toBe(L);
      expect(getThemeLogoPrint.mock.calls).toEqual([[L]]);
    });

    it("Remove hides it", async () => {
      setLocale("en-GB");
      const { el } = await mountEditing(inUse(withLogo({ light: L, dark: D })));
      await expect.poll(() => figure(el)).not.toBeNull();
      await pick(el, "light", null);
      expect(printed(el)).toBeNull();
    });

    /** The card's content box, its print figure, the figure's paper box and its caption. */
    async function measuredAt(width: number) {
      const before = { width: innerWidth, height: innerHeight };
      await page.viewport(width, 900);
      try {
        const { el } = await mountEditing(inUse(withLogo({ light: L })));
        await expect.poll(() => figure(el)?.getAttribute("aria-busy")).toBe("false");
        const section = q(el, "section.settings-card") as HTMLElement;
        const outer = section.getBoundingClientRect();
        const style = getComputedStyle(section);
        const contentRight =
          outer.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
        const shown = figure(el)!;
        return {
          contentRight,
          box: shown.getBoundingClientRect(),
          paper: shown.querySelector(".paper")!.getBoundingClientRect(),
          caption: shown.querySelector("figcaption")!.getBoundingClientRect(),
        };
      } finally {
        await page.viewport(before.width, before.height);
      }
    }

    it("on a 390 px screen the figure stays inside the card, its caption under the box", async () => {
      setLocale("en-GB");
      const { contentRight, box, paper, caption } = await measuredAt(390);
      expect(box.right).toBeLessThanOrEqual(contentRight + 0.5);
      expect(caption.top).toBeGreaterThanOrEqual(paper.bottom - 0.5);
    });

    it("on a 1280 px screen the caption sits beside the box", async () => {
      setLocale("en-GB");
      const { contentRight, box, paper, caption } = await measuredAt(1280);
      expect(box.right).toBeLessThanOrEqual(contentRight + 0.5);
      expect(caption.left).toBeGreaterThanOrEqual(paper.right);
      expect(caption.top).toBeLessThan(paper.bottom);
      expect(caption.bottom).toBeGreaterThan(paper.top);
    });
  });
});

describe("another dashboard changes the themes while this one edits", () => {
  const OTHER = theme("t-other", "Terrace", { ...WAITRON_CHOICES, brandColor: "#b12525" });

  async function newList(el: Card, list: ThemeList) {
    el.list = list;
    await el.updateComplete;
  }

  it("an unchanged draft follows a newer read", async () => {
    const { el } = await mountEditing(inUse(lucia));
    await newList(el, inUse(theme("t-lucia", "Bar Lucy", { ...LUCIA, corners: "square" })));
    expect(segmented(el, "corners").value).toBe("square");
    expect(preview(el).theme.light["--wt-radius-md"]).toBe(
      deriveTheme({ ...LUCIA, corners: "square" }).light["--wt-radius-md"],
    );
    expect(button(el, "save").variant).toBe("secondary");
    expect(button(el, "save").disabled).toBe(true);
  });

  it("a changed draft is kept over a newer read", async () => {
    const { el, saveTheme } = await mountEditing(inUse(lucia));
    await chooseSegment(el, "background", "Neutral");
    await newList(el, inUse(theme("t-lucia", "Bar Lucy", { ...LUCIA, corners: "square" })));
    expect(segmented(el, "background").value).toBe("neutral");
    expect(segmented(el, "corners").value).toBe("round");
    expect(button(el, "save").variant).toBe("primary");
    expect(button(el, "save").disabled).toBe(false);
    await userEvent.click(button(el, "save"));
    await expect.poll(() => saveTheme.mock.calls.length).toBe(1);
    expect(saveTheme.mock.calls[0]![1]).toEqual({ ...LUCIA, background: "neutral" });
  });

  it("a switch made elsewhere changes the editing line", async () => {
    setLocale("en-GB");
    const { el } = await mountEditing(inUse(lucia));
    await newList(el, { themes: [lucia, OTHER], inUse: "t-other" });
    expect(text(q(el, "[data-test=editing-line]"))).toBe(t("appearance.editing_not_in_use"));
    expect(q(el, "section.settings-card")!.hasAttribute("data-editing")).toBe(true);
    await newList(el, { themes: [lucia, OTHER], inUse: "t-lucia" });
    expect(text(q(el, "[data-test=editing-line]"))).toBe(
      "Theme in use: Bar Lucy. Saving changes every screen and updates the logo on the next receipt unless the department uses its own.",
    );
  });

  it("a theme deleted elsewhere keeps the draft", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await mountEditing(inUse(lucia));
    await chooseSegment(el, "corners", "Square");
    await newList(el, { themes: [OTHER], inUse: null });
    expect(q(el, "section.settings-card")!.hasAttribute("data-editing")).toBe(true);
    expect(segmented(el, "corners").value).toBe("square");
    expect(text(q(el, "[data-test=editing-line]"))).toBe(t("appearance.editing_not_in_use"));
    saveTheme.mockRejectedValueOnce({ code: "theme.not_found" });
    await userEvent.click(button(el, "save"));
    await expect.poll(() => bottom(el)).toBe(codeMessage("theme.not_found"));
    expect(button(el, "save").disabled).toBe(false);
    expect(q(el, "section.settings-card")!.hasAttribute("data-editing")).toBe(true);
  });
});

describe("readability warnings in the editor", () => {
  const TWO_FIXES = theme("t-hand", "By hand", {
    ...WAITRON_CHOICES,
    handSet: { light: { text: "#6a6a6a", "surface-sunken": "#bbbbbb" }, dark: {} },
  });

  async function lemonEditing() {
    const opened = await mountEditing(inUse(lucia));
    await typeInCode(opened.el, "#f2d300");
    return opened;
  }

  it("the lemon warns, as picked, and never blocks Save", async () => {
    setLocale("en-GB");
    const { el } = await lemonEditing();
    const warning = q(el, "[data-test=brand-warning-light]")!;
    expect(text(warning)).toBe(t("appearance.brand_warning_light"));
    expect(warning.querySelector("wt-icon")?.getAttribute("name")).toBe("warning");
    expect(getComputedStyle(warning.querySelector("wt-icon")!).color).toBe(
      computedColour(el.shadowRoot!, "var(--wt-color-warning)"),
    );
    expect(text(q(el, "[data-test=brand-fix-light]"))).toBe("Use #9d8a15 on light screens");
    expect(q(el, "[data-test=brand-warning-dark]")).toBeNull();
    expect(preview(el).theme.light["--wt-color-primary"]).toBe("#f2d300");
    expect(button(el, "save").disabled).toBe(false);
    expect(button(el, "save").variant).toBe("primary");
    expect(await bottom(el)).toBe("");
    expect(codeField(el).error).toBe("");
    expect(segmented(el, "background").error).toBe("");
    expect(segmented(el, "corners").error).toBe("");
  });

  it("keeps the preview on the last whole colour while hiding its warning and fixes", async () => {
    setLocale("en-GB");
    const smallText = theme("t-lucia", "Bar Lucy", { ...LUCIA, text: { size: { sm: 10 } } });
    const { el } = await mountEditing(inUse(smallText));
    await userEvent.click(q(el, '[data-color="#ededab"]')!);
    expect(q(el, "[data-test=fix-all]")).not.toBeNull();
    expect(q(el, "[data-test=brand-warning-light]")).not.toBeNull();
    const picker = q(el, 'input[name="brandColorPicker"]')!;
    expect(getComputedStyle(picker).backgroundImage).toBe("none");
    await typeInCode(el, "#12zz");
    expect(
      q(el, "[data-test=brand-warning-light], [data-test=brand-fix-light], [data-test=fix-all]"),
    ).toBeNull();
    expect(getComputedStyle(picker).backgroundImage).toContain("repeating-linear-gradient");
    expect(button(el, "pick-dark").disabled).toBe(false);
    expect(text(preview(el).shadowRoot!.querySelector(".held-note"))).toBe(
      "Showing #ededab until the colour code is complete",
    );
    expect(preview(el).theme.light["--wt-color-primary"]).toBe("#ededab");
    expect(button(el, "save").disabled).toBe(false);
    const customRow = q(el, ".custom-row")!;
    expect(customRow.getBoundingClientRect().bottom).toBe(
      customRow.closest("fieldset")!.getBoundingClientRect().bottom,
    );
    await userEvent.click(button(el, "save"));
    await codeField(el).updateComplete;
    const codeRoot = codeField(el).shadowRoot!;
    const codeBox = codeRoot.querySelector('[part="field"]')!.getBoundingClientRect();
    const error = codeRoot.querySelector("[data-error]")!.getBoundingClientRect();
    expect(picker.getBoundingClientRect().top).toBe(codeBox.top);
    expect(error.left).toBe(customRow.getBoundingClientRect().left);
    expect(error.right).toBe(customRow.getBoundingClientRect().right);
    expect(error.top).toBeGreaterThanOrEqual(codeBox.bottom);
    await typeInCode(el, "#ededab");
    expect(q(el, "[data-test=brand-warning-light]")).not.toBeNull();
    expect(text(preview(el).shadowRoot!.querySelector(".held-note"))).toBe("");
  });

  it("keeps the separate dark-screen colour available while the brand code is incomplete", async () => {
    const darkOwn = theme("t-own", "Own", {
      ...LUCIA,
      brandFix: {},
      handSet: { light: {}, dark: { primary: "#5fa77a" } },
    });
    const { el } = await mountEditing(inUse(darkOwn));
    await typeInCode(el, "#12zz");
    expect(preview(el).theme.dark["--wt-color-primary"]).toBe("#5fa77a");
    await userEvent.click(button(el, "use-brand"));
    await el.updateComplete;
    expect(preview(el).theme.dark["--wt-color-primary"]).toBe("#1e5b3a");
    expect(codeField(el).value).toBe("#12zz");
  });

  it("the fix is a draft change, and Undo puts the lemon back", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await lemonEditing();
    await userEvent.click(button(el, "brand-fix-light"));
    await el.updateComplete;
    expect(preview(el).theme.light["--wt-color-primary"]).toBe("#9d8a15");
    expect(text(q(el, "[data-test=brand-fixed-light]"))).toBe("Buttons on light screens: #9d8a15");
    expect(text(q(el, "[data-test=brand-undo-light]"))).toBe(t("appearance.undo"));
    expect(q(el, "[data-test=brand-warning-light]")).toBeNull();
    expect(button(el, "save").disabled).toBe(false);
    await userEvent.click(button(el, "brand-undo-light"));
    await el.updateComplete;
    expect(text(q(el, "[data-test=brand-warning-light]"))).toBe(
      t("appearance.brand_warning_light"),
    );
    expect(q(el, "[data-test=brand-fixed-light]")).toBeNull();
    expect(preview(el).theme.light["--wt-color-primary"]).toBe("#f2d300");
    await userEvent.click(button(el, "brand-fix-light"));
    await el.updateComplete;
    await userEvent.click(button(el, "cancel"));
    await el.updateComplete;
    expect(q(el, "section.settings-card")!.hasAttribute("data-editing")).toBe(false);
    expect(saveTheme).not.toHaveBeenCalled();
    expect(row(el, "brand")).toBe("Custom · #1e5b3a · dark screens #4a8562");
    expect(row(el, "background")).toBe("Tinted");
    expect(row(el, "corners")).toBe("Round");
  });

  it("a saved fix shows as fixed when the editor opens", async () => {
    setLocale("en-GB");
    const { el } = await mountEditing(inUse(lucia));
    expect(text(q(el, "[data-test=brand-fixed-dark]"))).toBe("Buttons on dark screens: #4a8562");
    expect(q(el, "[data-test=brand-undo-dark]")).not.toBeNull();
    expect(q(el, "[data-test=brand-warning-dark]")).toBeNull();
    expect(button(el, "save").variant).toBe("secondary");
    expect(button(el, "save").disabled).toBe(true);
  });

  it("picking another brand colour drops the fix", async () => {
    setLocale("en-GB");
    const { el } = await mountEditing(inUse(lucia));
    await userEvent.click(q(el, 'button.swatch[data-color="#b12525"]')!);
    await el.updateComplete;
    expect(q(el, "[data-test=brand-fixed-dark]")).toBeNull();
    expect(text(q(el, "[data-test=brand-warning-dark]"))).toBe(t("appearance.brand_warning_dark"));
    const tinted = deriveTheme({ ...LUCIA, brandColor: "#b12525", brandFix: {} }).warnings;
    expect(tinted.map((w) => [w.field, w.mode])).toEqual([["brandColor", "dark"]]);
    expect(text(q(el, "[data-test=brand-fix-dark]"))).toBe(`Use ${tinted[0]!.fix} on dark screens`);
    await chooseSegment(el, "background", "Neutral");
    expect(text(q(el, "[data-test=brand-fix-dark]"))).toBe("Use #d44943 on dark screens");
  });

  it("Fix all shows for two fixable warnings and fixes them", async () => {
    setLocale("en-GB");
    const rig = editRig(inUse(TWO_FIXES));
    const { el } = await mountWidget<Card>("dashboard-look-card", {
      api: rig.api,
      list: inUse(TWO_FIXES),
      canEdit: true,
    });
    const handRow = row(el, "hand");
    expect(handRow).toBe("Sunken areas (light), Text (light)");
    await userEvent.click(q(el, "[data-test=edit]")!);
    await el.updateComplete;
    expect(text(q(el, "[data-test=fix-all-line]"))).toBe("2 colours are hard to read.");
    expect(text(q(el, "[data-test=fix-all]"))).toBe(t("appearance.fix_all"));
    await userEvent.click(button(el, "fix-all"));
    await el.updateComplete;
    const fixed = fixAll(WAITRON_DEFAULTS, TWO_FIXES.choices!);
    expect(fixed.handSet.light).toEqual({ text: "#4a4a4a", "surface-sunken": "#bbbbbb" });
    expect(preview(el).theme).toEqual(deriveTheme(fixed));
    expect(q(el, "[data-test=fix-all-line]")).toBeNull();
    expect(button(el, "save").disabled).toBe(false);
    await userEvent.click(button(el, "cancel"));
    await el.updateComplete;
    expect(rig.api.saveTheme).not.toHaveBeenCalled();
    expect(row(el, "hand")).toBe(handRow);
  });

  it("shows no Fix all line for the lemon alone", async () => {
    const { el } = await lemonEditing();
    expect(q(el, "[data-test=brand-warning-light]")).not.toBeNull();
    expect(q(el, "[data-test=fix-all-line]")).toBeNull();
    expect(q(el, "[data-test=fix-all]")).toBeNull();
  });

  it("the warnings follow the screen language", async () => {
    setLocale("en-GB");
    const { el } = await lemonEditing();
    setLocale("es-ES");
    await el.updateComplete;
    expect(text(q(el, "[data-test=brand-warning-light]"))).toBe(
      es["appearance.brand_warning_light"],
    );
    expect(text(q(el, "[data-test=brand-fix-light]"))).toBe(
      es["appearance.brand_fix_light"].replace("{colour}", "#9d8a15"),
    );
  });

  it("the fixed line reads its colour, a dot, then Undo drawn as a link", async () => {
    setLocale("en-GB");
    const { el } = await lemonEditing();
    await userEvent.click(button(el, "brand-fix-light"));
    await el.updateComplete;
    const line = button(el, "brand-undo-light").closest("p")!;
    expect(text(line)).toBe("Buttons on light screens: #9d8a15 · Undo");
    const dot = line.querySelector("[data-test=brand-fixed-light] + *")!;
    expect(text(dot)).toBe("·");
    expect(dot.nextElementSibling).toBe(button(el, "brand-undo-light"));
  });

  it("Undo is a button drawn as a link", async () => {
    const { el } = await mountEditing(inUse(lucia));
    const undo = button(el, "brand-undo-dark");
    expect(undo.classList.contains("link")).toBe(true);
    const inner = undo.shadowRoot!.querySelector("button")!;
    expect(getComputedStyle(inner).textDecorationLine).toBe("underline");
  });
});

type HardToRead = HTMLElementTagNameMap["dashboard-hard-to-read-dialog"];
const hardToRead = (el: Card) => q(el, "dashboard-hard-to-read-dialog") as HardToRead;
const dialogOf = (el: Card) => hardToRead(el).shadowRoot!.querySelector("wt-dialog")!;
const dialogButton = (el: Card, name: string) =>
  hardToRead(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    `[data-test=${name}]`,
  );
const dialogLines = (el: Card) =>
  [...hardToRead(el).shadowRoot!.querySelectorAll("li")].map((li) => text(li));
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
const editing = (el: Card) => q(el, "section.settings-card")!.hasAttribute("data-editing");

describe("saving a draft that is hard to read", () => {
  async function lemonSave() {
    const opened = await mountEditing(inUse(lucia));
    await typeInCode(opened.el, "#f2d300");
    await userEvent.click(button(opened.el, "save"));
    await opened.el.updateComplete;
    await expect.poll(() => dialogOf(opened.el).open).toBe(true);
    return opened;
  }

  it("Save with a warning asks once, before any request", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await lemonSave();
    expect(dialogLines(el)).toEqual([
      "Brand colour: buttons are hard to see on light screens. Fix and save uses #9d8a15 there.",
    ]);
    expect(dialogButton(el, "fix-and-save")).not.toBeNull();
    expect(saveTheme).not.toHaveBeenCalled();
  });

  it("Back sends nothing and keeps the lemon", async () => {
    const { el, saveTheme } = await lemonSave();
    const closed = dialogClosed(dialogOf(el));
    await userEvent.click(dialogButton(el, "back")!);
    await closed;
    await el.updateComplete;
    expect(dialogOf(el).open).toBe(false);
    expect(hardToRead(el).open).toBe(false);
    expect(saveTheme).not.toHaveBeenCalled();
    expect(codeField(el).value).toBe("#f2d300");
    expect(editing(el)).toBe(true);
  });

  it("Escape is Back", async () => {
    const { el, saveTheme } = await lemonSave();
    const closed = dialogClosed(dialogOf(el));
    await userEvent.keyboard("{Escape}");
    await closed;
    await el.updateComplete;
    expect(dialogOf(el).open).toBe(false);
    expect(hardToRead(el).open).toBe(false);
    expect(saveTheme).not.toHaveBeenCalled();
    expect(codeField(el).value).toBe("#f2d300");
    expect(editing(el)).toBe(true);
  });

  it("Save anyway saves the lemon as it is", async () => {
    const { el, saveTheme } = await lemonSave();
    await userEvent.click(dialogButton(el, "save-anyway")!);
    await expect.poll(() => editing(el)).toBe(false);
    expect(saveTheme).toHaveBeenCalledTimes(1);
    expect(saveTheme.mock.calls[0]![1]).toEqual({
      ...LUCIA,
      brandColor: "#f2d300",
      brandFix: {},
    });
  });

  it("Fix and save saves the lemon with its light fix", async () => {
    const { el, saveTheme } = await lemonSave();
    await userEvent.click(dialogButton(el, "fix-and-save")!);
    await expect.poll(() => editing(el)).toBe(false);
    expect(saveTheme).toHaveBeenCalledTimes(1);
    expect(saveTheme.mock.calls[0]![1]).toEqual({
      ...LUCIA,
      brandColor: "#f2d300",
      brandFix: { light: true },
    });
  });

  it("a refused Fix and save keeps the fix in the draft", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await lemonSave();
    saveTheme.mockRejectedValueOnce({ code: "theme.not_found" });
    await userEvent.click(dialogButton(el, "fix-and-save")!);
    await expect.poll(() => bottom(el)).toBe(codeMessage("theme.not_found"));
    expect(editing(el)).toBe(true);
    expect(text(q(el, "[data-test=brand-fixed-light]"))).toBe("Buttons on light screens: #9d8a15");
    expect(button(el, "save").disabled).toBe(false);
  });

  it("no dialog with no warning", async () => {
    const { el, saveTheme } = await mountEditing(inUse(lucia));
    await chooseSegment(el, "corners", "Square");
    await userEvent.click(button(el, "save"));
    await expect.poll(() => saveTheme.mock.calls.length).toBe(1);
    expect(hardToRead(el)?.open ?? false).toBe(false);
  });

  it("Fix and save is offered exactly when Fix all leaves no warning", async () => {
    setLocale("en-GB");
    const blocked = theme("t-hand", "By hand", {
      ...WAITRON_CHOICES,
      handSet: { light: { text: "#555555", "surface-sunken": "#555555" }, dark: {} },
    });
    const opened = await mountEditing(inUse(blocked));
    await chooseSegment(opened.el, "corners", "Square");
    await userEvent.click(button(opened.el, "save"));
    await expect.poll(() => dialogOf(opened.el).open).toBe(true);
    expect(dialogLines(opened.el)).toEqual([
      "Sunken areas (light): Text hard to read on it. Fix and save uses #cacaca there.",
      "Text (light): no shade can be read while Sunken areas is set by hand to #555555.",
    ]);
    expect(dialogButton(opened.el, "fix-and-save")!.variant).toBe("primary");
    await userEvent.click(dialogButton(opened.el, "fix-and-save")!);
    await expect.poll(() => opened.saveTheme.mock.calls.length).toBe(1);
    const sent = opened.saveTheme.mock.calls[0]![1];
    expect(sent.handSet.light).toEqual({ text: "#555555", "surface-sunken": "#cacaca" });
    expect(sent).toEqual(
      normaliseChoices(fixAll(WAITRON_DEFAULTS, { ...blocked.choices!, corners: "square" })),
    );
    cleanupWidgets();

    const outlasts = theme("t-hand", "By hand", {
      ...WAITRON_CHOICES,
      handSet: { light: { text: "#aaaaaa", "surface-sunken": "#555555" }, dark: {} },
    });
    const { el } = await mountEditing(inUse(outlasts));
    await chooseSegment(el, "corners", "Square");
    await userEvent.click(button(el, "save"));
    await expect.poll(() => dialogOf(el).open).toBe(true);
    expect(dialogButton(el, "fix-and-save")).toBeNull();
    expect(dialogLines(el).join(" ")).not.toContain("Fix and save");
    expect(dialogButton(el, "save-anyway")!.variant).toBe("primary");
  });

  for (const choice of ["save-anyway", "fix-and-save"]) {
    it(`a double press of ${choice} saves once`, async () => {
      const { el, saveTheme } = await lemonSave();
      saveTheme.mockImplementation(() => new Promise(() => {}));
      const press = () =>
        hardToRead(el).dispatchEvent(
          new CustomEvent(`hard-to-read-${choice}`, { bubbles: true, composed: true }),
        );
      press();
      press();
      await el.updateComplete;
      expect(saveTheme).toHaveBeenCalledTimes(1);
    });
  }

  it("a double press of Save with no warning saves once", async () => {
    const { el, saveTheme } = await mountEditing(inUse(lucia));
    saveTheme.mockImplementation(() => new Promise(() => {}));
    await chooseSegment(el, "corners", "Square");
    button(el, "save").click();
    button(el, "save").click();
    await el.updateComplete;
    expect(saveTheme).toHaveBeenCalledTimes(1);
  });

  it("a quick second Save after a refused one opens a dialog that stays open", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await lemonSave();
    saveTheme.mockRejectedValueOnce({ code: "theme.not_found" });
    const firstClose = dialogClosed(dialogOf(el));
    dialogButton(el, "save-anyway")!.click();
    await expect.poll(() => saveTheme.mock.calls.length, { interval: 0 }).toBe(1);
    await el.updateComplete;
    await Promise.resolve();
    await el.updateComplete;
    button(el, "save").click();
    await el.updateComplete;
    await Promise.race([firstClose, frame().then(frame).then(frame)]);
    await frame();
    await el.updateComplete;
    expect(hardToRead(el).open).toBe(true);
    expect(dialogOf(el).open).toBe(true);
    expect(saveTheme).toHaveBeenCalledTimes(1);
  });
});

describe("text sizes that are hard to read", () => {
  const SMALL: ThemeChoices = { ...WAITRON_CHOICES, text: { size: { sm: 10, md: 9 } } };
  const small = theme("t-small", "Small text", SMALL);
  const LINES = [
    "Small text: 10 px is smaller than 12 px; text that small is often hard to read.",
    "Normal text: 9 px is smaller than 12 px; text that small is often hard to read.",
  ];

  async function smallSave() {
    const opened = await mountEditing(inUse(small));
    await chooseSegment(opened.el, "background", "Tinted");
    await userEvent.click(button(opened.el, "save"));
    await opened.el.updateComplete;
    await expect.poll(() => dialogOf(opened.el).open).toBe(true);
    return opened;
  }

  it("a text-only fix makes Save actionable", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await mountEditing(inUse(small));
    expect(text(q(el, "[data-test=fix-all-line]"))).toBe("2 text sizes are hard to read.");
    expect(button(el, "save").disabled).toBe(true);
    await userEvent.click(button(el, "fix-all"));
    await el.updateComplete;
    expect(button(el, "save").disabled).toBe(false);
    expect(button(el, "save").variant).toBe("primary");
    await userEvent.click(button(el, "save"));
    // A Hard to read dialog would hold the request until one of its buttons was pressed.
    await expect.poll(() => saveTheme.mock.calls.length).toBe(1);
    expect(saveTheme.mock.calls[0]![1].text).toEqual({ size: { sm: 12, md: 12 } });
  });

  it("Save opens Hard to read for a text warning alone", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await smallSave();
    expect(dialogLines(el)).toEqual(LINES.map((line) => `${line} Fix and save uses 12 px there.`));
    expect(dialogButton(el, "fix-and-save")).not.toBeNull();
    const closed = dialogClosed(dialogOf(el));
    await userEvent.click(dialogButton(el, "back")!);
    await closed;
    await el.updateComplete;
    expect(saveTheme).not.toHaveBeenCalled();
    expect(editing(el)).toBe(true);
  });

  it("Save anyway sends the small sizes", async () => {
    const { el, saveTheme } = await smallSave();
    await userEvent.click(dialogButton(el, "save-anyway")!);
    await expect.poll(() => editing(el)).toBe(false);
    expect(saveTheme).toHaveBeenCalledTimes(1);
    expect(saveTheme.mock.calls[0]![1].text).toEqual({ size: { sm: 10, md: 9 } });
  });

  it("Fix and save sends the fixed sizes", async () => {
    const { el, saveTheme } = await smallSave();
    await userEvent.click(dialogButton(el, "fix-and-save")!);
    await expect.poll(() => editing(el)).toBe(false);
    expect(saveTheme).toHaveBeenCalledTimes(1);
    expect(saveTheme.mock.calls[0]![1].text).toEqual({ size: { sm: 12, md: 12 } });
  });

  it("the saved card words a text warning saved anyway", async () => {
    setLocale("en-GB");
    const view = theme("t-small", "Small text", { ...WAITRON_CHOICES, text: { size: { sm: 10 } } });
    const el = await mount(inUse(view));
    const lines = [...el.shadowRoot!.querySelectorAll("[data-test=saved-warning]")];
    expect(lines.map((line) => text(line))).toEqual([LINES[0]]);
  });

  it("a colour and a size together show the mixed Fix all line", async () => {
    setLocale("en-GB");
    const view = theme("t-lemon", "Lemon", {
      ...WAITRON_CHOICES,
      brandColor: "#f2d300",
      text: { size: { sm: 10 } },
    });
    const { el } = await mountEditing(inUse(view));
    expect(text(q(el, "[data-test=fix-all-line]"))).toBe(
      "1 colour and 1 text size are hard to read.",
    );
  });
});

describe("Enter in the code box", () => {
  async function pressEnterInCode(el: Card) {
    codeField(el).shadowRoot!.querySelector("input")!.focus();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
  }

  it("saves a valid code with no warning once", async () => {
    const { el, saveTheme } = await mountEditing(inUse(lucia));
    await typeInCode(el, "#dd5f5f");
    expect(deriveTheme({ ...LUCIA, brandColor: "#dd5f5f", brandFix: {} }).warnings).toEqual([]);
    await pressEnterInCode(el);
    await expect.poll(() => editing(el)).toBe(false);
    expect(saveTheme).toHaveBeenCalledTimes(1);
    expect(saveTheme.mock.calls[0]![1]).toEqual({ ...LUCIA, brandColor: "#dd5f5f", brandFix: {} });
  });

  it("sends nothing while the draft is unchanged", async () => {
    const { el, saveTheme } = await mountEditing(inUse(lucia));
    await pressEnterInCode(el);
    await frame();
    expect(saveTheme).not.toHaveBeenCalled();
    expect(editing(el)).toBe(true);
  });

  it("opens Hard to read for a draft with a warning, before any request", async () => {
    const { el, saveTheme } = await mountEditing(inUse(lucia));
    await typeInCode(el, "#f2d300");
    await pressEnterInCode(el);
    await expect.poll(() => dialogOf(el).open).toBe(true);
    expect(saveTheme).not.toHaveBeenCalled();
    expect(editing(el)).toBe(true);
  });
});

describe("a save answer that arrives after the card was taken out and put back", () => {
  async function detachedWhileSaving() {
    setLocale("en-GB");
    const opened = await mountEditing(inUse(lucia));
    let settle!: { resolve: (view: ThemeView) => void; reject: (error: unknown) => void };
    opened.saveTheme.mockImplementationOnce(
      () =>
        new Promise<ThemeView>((resolve, reject) => {
          settle = { resolve, reject };
        }),
    );
    const heard = vi.fn();
    opened.el.addEventListener("themes-changed", heard);
    await chooseSegment(opened.el, "corners", "Square");
    await userEvent.click(button(opened.el, "save"));
    await expect.poll(() => opened.saveTheme.mock.calls.length).toBe(1);
    const parent = opened.el.parentNode!;
    opened.el.remove();
    parent.appendChild(opened.el);
    await opened.el.updateComplete;
    await chooseSegment(opened.el, "background", "Neutral");
    return { ...opened, settle, heard };
  }

  it("an old success neither announces a save nor closes or replaces the new draft", async () => {
    const { el, settle, heard } = await detachedWhileSaving();
    settle.resolve(saved("t-lucia", "Bar Lucy", { ...LUCIA, corners: "square" }));
    await frame();
    await el.updateComplete;
    expect(heard).not.toHaveBeenCalled();
    expect(editing(el)).toBe(true);
    expect(segmented(el, "background").value).toBe("neutral");
    expect(segmented(el, "corners").value).toBe("square");
    expect(button(el, "save").disabled).toBe(false);
  });

  it("an old refusal shows nothing on the new editor", async () => {
    const { el, settle } = await detachedWhileSaving();
    settle.reject({ code: "theme.not_found" });
    await frame();
    await el.updateComplete;
    expect(await bottom(el)).toBe("");
    expect(editing(el)).toBe(true);
    expect(segmented(el, "background").value).toBe("neutral");
    expect(button(el, "save").disabled).toBe(false);
  });
});

class LookLeaveHost extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;
  list!: ThemeList;
  canEdit = true;
  static override properties = { canEdit: { attribute: false } };
  override render() {
    return html`<dashboard-look-card
        .api=${this.api}
        .list=${this.list}
        .canEdit=${this.canEdit}
      ></dashboard-look-card>
      ${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("look-card-leave-host", LookLeaveHost);

describe("the editor's spacing and wrapping at phone and desk widths", () => {
  async function onDesk(run: () => Promise<void>): Promise<void> {
    const { innerWidth: width, innerHeight: height } = window;
    await page.viewport(1280, 900);
    try {
      await run();
    } finally {
      await page.viewport(width, height);
    }
  }
  async function resize(el: Card, cardWidth: number) {
    el.parentElement!.style.width = `${cardWidth}px`;
    await frame();
    await frame();
  }
  const rect = (node: Element) => node.getBoundingClientRect();

  for (const cardWidth of [358, 700, 1000]) {
    it(`leaves a space between the preview and the buttons in a ${cardWidth}px card`, async () => {
      await onDesk(async () => {
        setLocale("es-ES");
        const { el } = await mountEditing(inUse(lucia));
        await resize(el, cardWidth);
        // Scrolled to the end, so the held row rests where the form lays it out.
        scrollTo(0, document.documentElement.scrollHeight);
        try {
          const gap = rect(q(el, "wt-form-actions")!).top - rect(preview(el)).bottom;
          expect(gap).toBeGreaterThanOrEqual(16);
        } finally {
          scrollTo(0, 0);
        }
      });
    });
  }

  for (const cardWidth of [310, 358]) {
    it(`leaves a space between the preview and Use Waitron's look in a ${cardWidth}px card`, async () => {
      await onDesk(async () => {
        setLocale("es-ES");
        const { el } = await mountEditing(inUse(lucia));
        await resize(el, cardWidth);
        const gap = rect(button(el, "use-waitron")).top - rect(preview(el)).bottom;
        expect(gap).toBeGreaterThanOrEqual(16);
      });
    });
  }

  for (const [locale, cardWidth] of [
    ["es-ES", 358],
    ["en-GB", 358],
    ["es-ES", 800],
    ["en-GB", 800],
    ["es-ES", 1000],
    ["en-GB", 1000],
  ] as const) {
    it(`draws the fixed line's "·" only beside Undo on the colour's line (${locale}, ${cardWidth}px)`, async () => {
      await onDesk(async () => {
        setLocale(locale);
        for (const mode of ["light", "dark"] as const) {
          const { el } = await fixedLine(mode);
          await resize(el, cardWidth);
          const words = q(el, `[data-test=brand-fixed-${mode}]`)!;
          words.scrollIntoView({ block: "center" });
          const found = dotOf(el.shadowRoot!, words, button(el, `brand-undo-${mode}`));
          const label = `${mode} ${JSON.stringify(found)}`;
          expect(found.drawn, label).toBe(found.undoOnColourLine);
          if (found.drawn) expect(found.dotOnColourLine, label).toBe(true);
          // One column, its choices far wider than the line, even in a wider font.
          if (locale === "en-GB" && cardWidth === 800) expect(found.drawn, label).toBe(true);
          cleanupWidgets();
        }
      });
    });
  }

  for (const locale of ["en-GB", "es-ES"] as const) {
    it(`drops the "·" when Use the brand colour wraps to a line of its own (${locale})`, async () => {
      await onDesk(async () => {
        setLocale(locale);
        const { el } = await mountEditing(inUse(DARK_OWN));
        const words = q(el, "[data-test=dark-own]")!;
        const link = button(el, "use-brand");
        const at = async (cardWidth: number) => {
          await resize(el, cardWidth);
          // elementFromPoint sees only what is inside the viewport.
          words.scrollIntoView({ block: "center" });
          return dotOf(el.shadowRoot!, words, link);
        };
        const wordLines = () => {
          const range = document.createRange();
          range.selectNodeContents(words);
          return range.getClientRects().length;
        };
        const oneColumn = 880;
        await at(oneColumn);
        const left = el.getBoundingClientRect().left;
        const slack =
          el.getBoundingClientRect().right - words.parentElement!.getBoundingClientRect().right;
        const between = Math.round(
          (words.getBoundingClientRect().right - left + link.getBoundingClientRect().right - left) /
            2 +
            slack,
        );
        const fits = async (width: number) =>
          !(await at(width)).undoOnColourLine && wordLines() === 1;
        let narrowWidth = (await fits(between)) ? between : 0;
        for (let width = oneColumn; narrowWidth === 0 && width > 0; width -= 2) {
          if (await fits(width)) narrowWidth = width;
        }
        expect(narrowWidth).toBeGreaterThan(0);
        const narrow = await at(narrowWidth);
        expect(wordLines()).toBe(1);
        expect(narrow.undoOnColourLine, JSON.stringify(narrow)).toBe(false);
        expect(narrow.drawn, JSON.stringify(narrow)).toBe(false);
        // One column with room to spare; at 1000 px the editor has two and this line wraps.
        const wide = await at(oneColumn);
        expect(wide.undoOnColourLine, JSON.stringify(wide)).toBe(true);
        expect(wide.drawn, JSON.stringify(wide)).toBe(true);
        expect(wide.dotOnColourLine, JSON.stringify(wide)).toBe(true);
      });
    });
  }

  /** Bar Lucy opens with its dark fix taken; the lemon's light fix is taken here. */
  async function fixedLine(mode: "light" | "dark") {
    const opened = await mountEditing(inUse(lucia));
    if (mode === "light") {
      await typeInCode(opened.el, "#f2d300");
      await userEvent.click(button(opened.el, "brand-fix-light"));
      await opened.el.updateComplete;
    }
    return opened;
  }

  for (const cardWidth of [358, 1000]) {
    it(`sets Pick a different colour for dark screens flush under the dark-screens line (${cardWidth}px)`, async () => {
      await onDesk(async () => {
        setLocale("en-GB");
        const { el } = await mountEditing(inUse(lucia));
        await resize(el, cardWidth);
        const words = q(el, "[data-test=brand-fixed-dark]")!;
        const link = button(el, "pick-dark");
        const startOf = (node: Element) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return range.getClientRects()[0]!.left;
        };
        expect(Math.abs(startOf(link) - startOf(words))).toBeLessThanOrEqual(1);
        expect(rect(link).top - rect(words.parentElement!).bottom).toBeLessThanOrEqual(4);
      });
    });
  }

  for (const [shown, code] of [
    ["light", "#f2d300"],
    ["dark", undefined],
  ] as const) {
    it(`keeps the ${shown} brand warning's gap to its fix, and the dark-screens link's below it`, async () => {
      await onDesk(async () => {
        setLocale("en-GB");
        const { el } = await mountEditing(inUse(lucia));
        await resize(el, 1000);
        await userEvent.click(button(el, "brand-undo-dark"));
        await el.updateComplete;
        if (code !== undefined) await typeInCode(el, code);
        expect(q(el, "[data-test=brand-fixed-dark]")).toBeNull();
        const warnings = [...el.shadowRoot!.querySelectorAll("[data-test^=brand-warning-]")];
        expect(warnings.map((w) => w.getAttribute("data-test"))).toEqual([
          `brand-warning-${shown}`,
        ]);
        // The choices' own gap, --wt-space-4.
        const fix = button(el, `brand-fix-${shown}`).parentElement!;
        expect(rect(fix).top - rect(warnings[0]!).bottom).toBeGreaterThanOrEqual(15);
        const link = button(el, "pick-dark").parentElement!;
        expect(rect(link).top - rect(fix).bottom).toBeGreaterThanOrEqual(15);
      });
    });
  }

  it("keeps the saved warning's icon its full size when the line wraps", async () => {
    await onDesk(async () => {
      setLocale("es-ES");
      const lemon = theme("t-lemon", "Lemon Cafe", { ...WAITRON_CHOICES, brandColor: "#f2d300" });
      const el = await mount(inUse(lemon));
      const line = q(el, "[data-test=saved-warning]")!;
      const icon = line.querySelector("wt-icon")!;
      await resize(el, 1000);
      const wide = rect(icon).width;
      await resize(el, 300);
      expect(rect(line).height).toBeGreaterThan(rect(icon).height * 1.5);
      expect(rect(icon).width).toBe(wide);
    });
  });
});

describe("the Text size slider", () => {
  const slider = (el: Card) =>
    q(el, "wt-slider[name=textScale]") as HTMLElementTagNameMap["wt-slider"];
  const range = (el: Card) => slider(el).shadowRoot!.querySelector("input")!;
  const sizesLine = (el: Card) => text(q(el, "[data-test=text-sizes]"));
  const sizes = (sm: number, md: number, lg: number, xl: number) =>
    fill("appearance.text_sizes", {
      sm: String(sm),
      md: String(md),
      lg: String(lg),
      xl: String(xl),
    }).replace(/\s+/g, " ");
  /** A drag to `value` and its release, as the browser sends them. */
  async function slide(el: Card, value: number) {
    const input = range(el);
    input.value = String(value);
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    input.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    await el.updateComplete;
    await slider(el).updateComplete;
  }

  it("comes after Corners, at 100% with Waitron's sizes", async () => {
    setLocale("en-GB");
    const { el } = await mountEditing(inUse(lucia));
    const control = slider(el);
    expect(control).not.toBeNull();
    expect(segmented(el, "corners").nextElementSibling).toBe(control);
    expect(control.label).toBe(t("appearance.text_size"));
    expect(control.min).toBe(100);
    expect(control.max).toBe(130);
    expect(control.step).toBe(5);
    expect(control.marks).toBe(true);
    expect([...control.shadowRoot!.querySelectorAll('[part="mark-label"]')].map(text)).toEqual([
      "100",
      "105",
      "110",
      "115",
      "120",
      "125",
      "130",
    ]);
    expect(control.continuous).toBe(true);
    expect(control.value).toBe(100);
    expect(text(control.shadowRoot!.querySelector("[part=value]"))).toBe("100%");
    expect(range(el).getAttribute("aria-valuetext")).toBe(
      fill("appearance.text_size_spoken", { n: "100" }),
    );
    expect(control.hint).toBe(t("appearance.text_size_hint"));
    expect(sizesLine(el)).toBe(sizes(12, 14, 18, 22));
  });

  it("draws its value in Spanish as the screen language prints a percent", async () => {
    setLocale("es-ES");
    const { el } = await mountEditing(inUse(lucia));
    expect(text(slider(el).shadowRoot!.querySelector("[part=value]"))).toBe(
      new Intl.NumberFormat("es-ES", { style: "percent" }).format(1).replace(/\s+/g, " "),
    );
    expect(slider(el).label).toBe(es["appearance.text_size"]);
    expect(sizesLine(el)).toBe(sizes(12, 14, 18, 22));
  });

  it("draws its label at the size and colour of Background's and Corners' labels", async () => {
    const { el } = await mountEditing(inUse(lucia));
    const drawn = (label: Element) => {
      const style = getComputedStyle(label);
      return [style.fontSize, style.color];
    };
    const ours = drawn(slider(el).shadowRoot!.querySelector("[part=label]")!);
    expect(ours[0]).toBe("12px");
    for (const name of ["background", "corners"]) {
      expect([name, ...drawn(segmented(el, name).shadowRoot!.querySelector(".label")!)]).toEqual([
        name,
        ...ours,
      ]);
    }
  });

  it("moving it changes the draft, the line of sizes and the preview, and nothing else", async () => {
    setLocale("en-GB");
    const { el } = await mountEditing(inUse(lucia));
    slider(el).dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: 120 }, bubbles: true, composed: true }),
    );
    await el.updateComplete;
    expect(sizesLine(el)).toBe(sizes(14, 17, 22, 26));
    expect(preview(el).theme.light["--wt-font-size-md"]).toBe("1.0625rem");
    expect(preview(el).theme.dark["--wt-font-size-md"]).toBe("1.0625rem");
    const label = slider(el).shadowRoot!.querySelector("[part=label]")!;
    expect(getComputedStyle(label).fontSize).toBe("12px");
    expect(getComputedStyle(el).getPropertyValue("--wt-font-size-sm").trim()).toBe("0.75rem");
    expect(getComputedStyle(el).getPropertyValue("--wt-font-size-md").trim()).toBe("0.875rem");
    expect(button(el, "save").disabled).toBe(false);
    expect(button(el, "save").variant).toBe("primary");
  });

  it("a value off its steps changes nothing", async () => {
    setLocale("en-GB");
    const { el } = await mountEditing(inUse(lucia));
    slider(el).dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: 112 }, bubbles: true, composed: true }),
    );
    await el.updateComplete;
    expect(sizesLine(el)).toBe(sizes(12, 14, 18, 22));
    expect(preview(el).theme.light["--wt-font-size-md"]).toBe("0.875rem");
    expect(button(el, "save").disabled).toBe(true);
  });

  it("the line of sizes follows a drag before release", async () => {
    setLocale("en-GB");
    const { el } = await mountEditing(inUse(lucia));
    const input = range(el);
    const changes = vi.fn();
    input.addEventListener("change", changes);
    input.value = "125";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(sizesLine(el)).toBe(sizes(15, 18, 23, 28));
    expect(changes).not.toHaveBeenCalled();
    expect(button(el, "save").disabled).toBe(false);
  });

  it("Save sends the text size", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await mountEditing(inUse(lucia));
    await slide(el, 120);
    await userEvent.click(button(el, "save"));
    await expect.poll(() => saveTheme.mock.calls.length).toBe(1);
    expect(saveTheme.mock.calls[0]![1]).toEqual({ ...LUCIA, textScale: 120 });
  });

  it("Cancel and Use Waitron's look put 100% back", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await mountEditing(inUse(lucia));
    await slide(el, 125);
    expect(slider(el).value).toBe(125);
    await userEvent.click(button(el, "use-waitron"));
    await el.updateComplete;
    expect(slider(el).value).toBe(100);
    expect(sizesLine(el)).toBe(sizes(12, 14, 18, 22));
    await slide(el, 125);
    await userEvent.click(button(el, "cancel"));
    await el.updateComplete;
    expect(q(el, "section.settings-card")!.hasAttribute("data-editing")).toBe(false);
    expect(saveTheme).not.toHaveBeenCalled();
    await userEvent.click(q(el, "[data-test=edit]")!);
    await el.updateComplete;
    expect(slider(el).value).toBe(100);
    expect(sizesLine(el)).toBe(sizes(12, 14, 18, 22));
    expect(button(el, "save").disabled).toBe(true);
  });

  it("a saved size opens on the slider", async () => {
    setLocale("en-GB");
    const { el } = await mountEditing(inUse(theme("t-big", "Big", { ...LUCIA, textScale: 130 })));
    expect(slider(el).value).toBe(130);
    expect(text(slider(el).shadowRoot!.querySelector("[part=value]"))).toBe("130%");
    expect(sizesLine(el)).toBe(sizes(16, 18, 23, 29));
    expect(button(el, "save").disabled).toBe(true);
  });

  it("the slider is disabled while a save is in flight", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await mountEditing(inUse(lucia));
    await slide(el, 110);
    let answer!: () => void;
    saveTheme.mockImplementationOnce(
      (id, choices) =>
        new Promise((resolve) => {
          answer = () => resolve(saved(id, "Bar Lucy", choices));
        }),
    );
    expect(slider(el).disabled).toBe(false);
    await userEvent.click(button(el, "save"));
    await expect.poll(() => saveTheme.mock.calls.length).toBe(1);
    await el.updateComplete;
    expect(slider(el).disabled).toBe(true);
    answer();
    await expect
      .poll(() => q(el, "section.settings-card")!.hasAttribute("data-editing"))
      .toBe(false);
  });

  it("Use Waitron's look clears a text-size refusal with the size", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await mountEditing(inUse(lucia));
    await slide(el, 115);
    saveTheme.mockRejectedValueOnce({
      code: "theme.invalid",
      params: { field: "textScale", reason: "bad_value" },
    });
    await userEvent.click(button(el, "save"));
    await expect.poll(() => slider(el).error).toBe(t("appearance.bad_text_size"));
    await userEvent.click(button(el, "use-waitron"));
    await el.updateComplete;
    expect(slider(el).value).toBe(100);
    expect(slider(el).error).toBe("");
    expect(await bottom(el)).toBe("");
  });

  it("a refusal naming textScale is explained under the slider", async () => {
    setLocale("en-GB");
    const { el, saveTheme } = await mountEditing(inUse(lucia));
    await slide(el, 115);
    const refusal = { code: "theme.invalid", params: { field: "textScale", reason: "bad_value" } };
    saveTheme.mockRejectedValueOnce(refusal);
    await userEvent.click(button(el, "save"));
    await expect.poll(() => slider(el).error).toBe(t("appearance.bad_text_size"));
    await slider(el).updateComplete;
    expect(range(el).getAttribute("aria-invalid")).toBe("true");
    expect(await bottom(el)).toBe(t("form.fix_fields"));
    expect(button(el, "save").disabled).toBe(false);
    await expect.poll(() => slider(el).shadowRoot!.activeElement).toBe(range(el));

    await slide(el, 120);
    expect(slider(el).error).toBe("");
    expect(await bottom(el)).toBe("");

    saveTheme.mockRejectedValueOnce(refusal);
    await userEvent.click(button(el, "save"));
    await expect.poll(() => slider(el).error).toBe(t("appearance.bad_text_size"));
    let answer!: () => void;
    saveTheme.mockImplementationOnce(
      (id, choices) =>
        new Promise((resolve) => {
          answer = () => resolve(saved(id, "Bar Lucy", choices));
        }),
    );
    await userEvent.click(button(el, "save"));
    await expect.poll(() => saveTheme.mock.calls.length).toBe(3);
    await el.updateComplete;
    expect(slider(el).error).toBe("");
    expect(await bottom(el)).toBe("");
    answer();
    await expect
      .poll(() => q(el, "section.settings-card")!.hasAttribute("data-editing"))
      .toBe(false);
  });

  it("at 390 px and 130% the editor's controls stay inside the card", async () => {
    setLocale("en-GB");
    const before = { width: innerWidth, height: innerHeight };
    const sizeOf = (node: Element) => getComputedStyle(node).fontSize;
    const inPreview = (el: Card, selector: string) =>
      [...preview(el).shadowRoot!.querySelectorAll(selector)].filter(
        (node) => node.getClientRects().length > 0,
      );
    /** Names each control not drawn wholly inside the card. */
    function outsideCard(el: Card): string[] {
      const card = q(el, "section.settings-card")!.getBoundingClientRect();
      const named = (selector: string, label: string) =>
        inPreview(el, selector).map((node, i) => [`${label} ${i + 1}`, node] as const);
      const parts = [
        ["slider", slider(el)] as const,
        ["line of sizes", q(el, "[data-test=text-sizes]")!] as const,
        ...named(".panel", "preview panel"),
        ...named("[data-test=preview-tile]", "till button"),
        ...named("[data-test=preview-bill-line]", "bill line"),
        ...["use-waitron", "save-as-new", "cancel", "save"].map(
          (name) => [name, button(el, name)] as const,
        ),
      ];
      expect(parts.filter(([name]) => name.startsWith("bill line"))).toHaveLength(1);
      return parts
        .map(([name, node]) => [name, node.getBoundingClientRect()] as const)
        .filter(
          ([, box]) =>
            box.left < card.left - 0.5 ||
            box.right > card.right + 0.5 ||
            box.top < card.top - 0.5 ||
            box.bottom > card.bottom + 0.5,
        )
        .map(([name, box]) => `${name} ${box.left},${box.top},${box.right},${box.bottom}`);
    }
    /** Names each segmented choice drawn past the card's border or its own row's edge. */
    function choicesOutsideCard(el: Card): string[] {
      const card = q(el, "section.settings-card")!.getBoundingClientRect();
      const out: string[] = [];
      for (const [name, count] of [
        ["background", 2],
        ["corners", 3],
      ] as const) {
        const group = segmented(el, name).shadowRoot!.querySelector('[role="radiogroup"]')!;
        const choices = [...group.querySelectorAll("button")];
        expect(choices, name).toHaveLength(count);
        if (group.scrollWidth > group.clientWidth) out.push(`${name} row overflows`);
        for (const choice of choices) {
          const box = choice.getBoundingClientRect();
          if (box.left < card.left - 0.5 || box.right > card.right + 0.5) {
            out.push(`${name} «${choice.textContent!.trim()}» ${box.left},${box.right}`);
          }
        }
      }
      return out;
    }
    async function settled(el: Card): Promise<void> {
      await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await preview(el).updateComplete;
    }
    async function checkBothPanels(el: Card, fontSize: string) {
      const picker = preview(el).shadowRoot!.querySelector("wt-segmented-control")!;
      for (const mode of ["light", "dark"] as const) {
        await page
          .elementLocator(picker)
          .getByRole("radio", {
            name: t(`appearance.preview_${mode}`),
          })
          .click();
        expect(inPreview(el, ".bill-name").map(sizeOf), mode).toEqual([fontSize]);
        expect(outsideCard(el), mode).toEqual([]);
      }
      expect(button(el, "save").disabled).toBe(true);
    }
    try {
      await page.viewport(390, 844);
      const plain = (await mountEditing(inUse(lucia))).el;
      await settled(plain);
      expect(sizeOf(q(plain, "[data-test=text-sizes]")!), "the line of sizes at 100%").toBe("12px");
      await checkBothPanels(plain, "14px");
      cleanupWidgets();

      document.adoptedStyleSheets = [...document.adoptedStyleSheets, TEXT_130_SHEET];
      const big = theme("t-big", "Big", { ...LUCIA, textScale: 130 });
      const { el } = await mountEditing(inUse(big));
      await settled(el);
      expect(sizeOf(q(el, "[data-test=text-sizes]")!), "the line of sizes at 130%").toBe("16px");
      await checkBothPanels(el, "18px");
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
      expect(choicesOutsideCard(el), "the choices at 130%").toEqual([]);
      cleanupWidgets();

      setLocale("es-ES");
      const spanish = (await mountEditing(inUse(big))).el;
      // The real page's padding around the card: index.html's body and the shell's .body.
      spanish.parentElement!.style.paddingInline = "calc(var(--wt-space-5) + var(--wt-space-4))";
      await settled(spanish);
      // The choices refit a frame after they are resized, so the narrower card needs two more.
      for (let i = 0; i < 2; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
      const card = q(spanish, "section.settings-card")!.getBoundingClientRect();
      expect([card.left, card.right], "the card where the real page puts it").toEqual([40, 350]);
      expect(
        segmented(spanish, "corners").options.map((option) => option.label),
        "the corners read in Spanish",
      ).toEqual(["Rectas", "Estándar", "Redondeadas"]);
      await checkBothPanels(spanish, "18px");
      expect(choicesOutsideCard(spanish), "the choices in Spanish at 130%").toEqual([]);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
    } finally {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (sheet) => sheet !== TEXT_130_SHEET,
      );
      await page.viewport(before.width, before.height);
    }
  });
});

describe("the editor's Save row in a short scroller", () => {
  it("stays in view at the bottom while the form's first fields are in view", async () => {
    const { el } = await mountEditing(inUse(lucia));
    const scroller = el.parentElement!;
    scroller.style.height = "300px";
    scroller.style.overflow = "auto";
    const logo = q(el, "dashboard-theme-logo-field")!;
    logo.scrollIntoView({ block: "start" });
    const view = scroller.getBoundingClientRect();
    const firstField = logo.getBoundingClientRect();
    expect(firstField.top).toBeGreaterThanOrEqual(view.top - 0.5);
    expect(firstField.top).toBeLessThan(view.bottom);
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    const row = q(el, "wt-form-actions")!.getBoundingClientRect();
    expect(row.top).toBeGreaterThanOrEqual(view.top);
    expect(row.bottom).toBeLessThanOrEqual(view.bottom + 0.5);
  });

  it("draws Use Waitron's look level with Save when they share a line", async () => {
    const before = [innerWidth, innerHeight] as const;
    await page.viewport(1280, 900);
    try {
      setLocale("en-GB");
      const { el } = await mountEditing(inUse(lucia));
      el.parentElement!.style.width = "1000px";
      await new Promise((resolve) => requestAnimationFrame(resolve));
      scrollTo(0, document.documentElement.scrollHeight);
      const use = button(el, "use-waitron").getBoundingClientRect();
      const save = button(el, "save").getBoundingClientRect();
      expect(save.left).toBeGreaterThan(use.right);
      expect(use.top).toBeCloseTo(save.top, 0);
    } finally {
      scrollTo(0, 0);
      await page.viewport(...before);
    }
  });
});
