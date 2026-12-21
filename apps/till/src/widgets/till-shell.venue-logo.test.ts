import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import {
  applyTokens,
  currentVenueLogo,
  reportVenueLogoFailure,
  startVenueTheme,
  VENUE_THEME_STORAGE_KEY,
  type WtVenueLogo,
} from "@waitron/ui";
import { FIXTURE_ANSWER } from "@waitron/ui/test/venue-theme-fixture.js";
import { nextLogoLoad, png } from "@waitron/ui/test/venue-logo-fixture.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget as mountBaseWidget,
} from "./test-helpers.js";
import "./till-shell.js";
import type { TillShell } from "./till-shell.js";

const LEGAL_NAME = "Pete's Bar Ltd";
const LIGHT = png(120, 40);

const never = () => new Promise<Response>(() => {});
const rejecting = () => Promise.reject(new TypeError("Failed to fetch"));

const withLogo = (light: string, dark: string | null = null, hash = "logo-hash") => ({
  ...FIXTURE_ANSWER,
  hash,
  logo: { light, dark },
});

/** Starts the venue theme from a stored copy, or with none when `answer` is null (waiting). */
function startFrom(answer: unknown): void {
  if (answer === null) localStorage.removeItem(VENUE_THEME_STORAGE_KEY);
  else localStorage.setItem(VENUE_THEME_STORAGE_KEY, JSON.stringify(answer));
  startVenueTheme(document.documentElement, { fetchImpl: never });
}

const bar: Partial<TillShell> = {
  formFactor: "phone-portrait",
  activeScreen: "floor",
  operatorName: "Anna Fletcher",
  affordances: ["station", "expo"],
  legalName: LEGAL_NAME,
};

const mount = (props: Partial<TillShell> = {}, theme?: "light" | "dark") =>
  mountBaseWidget<TillShell>("till-shell", { ...bar, ...props }, theme);

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function settle(el: TillShell): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await frame();
    await el.updateComplete;
  }
}

const head = (el: TillShell) => el.shadowRoot!.querySelector<HTMLElement>(".head")!;
const logoOf = (el: TillShell) => head(el)?.querySelector<WtVenueLogo>("wt-venue-logo") ?? null;
const word = (el: TillShell) => el.shadowRoot!.querySelector<HTMLElement>(".brand");
const shown = (node: Element | null) => node?.checkVisibility() ?? false;
async function atViewport(width: number, run: () => Promise<void>): Promise<void> {
  const before = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(width, 844);
  await frame();
  try {
    await run();
  } finally {
    await page.viewport(before.width, before.height);
  }
}

beforeEach(() => {
  applyTokens(document.documentElement);
});

afterEach(() => {
  cleanupWidgets();
  localStorage.removeItem(VENUE_THEME_STORAGE_KEY);
  startVenueTheme(document.documentElement, { fetchImpl: rejecting });
});

describe("the venue logo above a handheld’s no-zones screen", () => {
  it("shows the Waitron word when the venue has no logo", async () => {
    startFrom(FIXTURE_ANSWER);
    await atViewport(844, async () => {
      const { el } = await mount();
      await settle(el);
      expect(logoOf(el)).toBeNull();
      expect(word(el)?.textContent).toBe("Waitron");
      expect(shown(word(el))).toBe(true);
    });
  });

  it("a venue logo takes the word's place, named by the legal name", async () => {
    startFrom(withLogo(LIGHT));
    await atViewport(844, async () => {
      const loads = nextLogoLoad();
      const { el } = await mount();
      const logo = logoOf(el)!;
      expect(logo).not.toBeNull();
      expect(logo.parentElement).toBe(head(el));
      expect(logo.getAttribute("size")).toBe("bar");
      expect(logo.getAttribute("light")).toBe(LIGHT);
      expect(logo.hasAttribute("dark")).toBe(false);
      expect(logo.getAttribute("alt")).toBe(LEGAL_NAME);
      const { img } = await loads;
      expect(img.alt).toBe(LEGAL_NAME);
      expect(img.getBoundingClientRect().height).toBeCloseTo(32, 0);
      expect(shown(word(el))).toBe(false);
      expect(head(el).querySelector(":scope > .brand")).toBeNull();
      await settle(el);
      expect(img.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        el.shadowRoot!.querySelector("main")!.getBoundingClientRect().top,
      );
    });
  });

  it("names the logo by a legal name that arrives later", async () => {
    startFrom(withLogo(LIGHT));
    await atViewport(844, async () => {
      const { el } = await mount({ legalName: "" });
      expect(logoOf(el)!.getAttribute("alt")).toBe("");
      el.legalName = LEGAL_NAME;
      await el.updateComplete;
      expect(logoOf(el)!.getAttribute("alt")).toBe(LEGAL_NAME);
    });
  });

  it("a logo reported failed is cleared once the bar loads it", async () => {
    const answer = withLogo(LIGHT);
    startFrom(answer);
    reportVenueLogoFailure(answer.logo);
    expect(currentVenueLogo()).toEqual({ kind: "logo", logo: answer.logo, failed: true });
    await atViewport(844, async () => {
      const loads = nextLogoLoad();
      const { el } = await mount();
      expect((await loads).logo).toBe(logoOf(el));
      await expect
        .poll(() => currentVenueLogo())
        .toEqual({ kind: "logo", logo: answer.logo, failed: false });
    });
  });

  it("waiting draws an empty bar-high box", async () => {
    startFrom(null);
    await atViewport(844, async () => {
      const { el } = await mount();
      await settle(el);
      const logo = logoOf(el)!;
      expect(logo).not.toBeNull();
      expect(logo.getAttribute("size")).toBe("bar");
      expect(logo.hasAttribute("light")).toBe(false);
      expect(logo.children).toHaveLength(0);
      expect(word(el)).toBeNull();
      const box = logo.shadowRoot!.querySelector(".box")!.getBoundingClientRect();
      expect(box.height).toBeCloseTo(32, 0);
    });
  });

  it("a failed logo shows the word through the fallback slot", async () => {
    startFrom(withLogo("/no-such.png"));
    await atViewport(844, async () => {
      const { el } = await mount();
      const logo = logoOf(el)!;
      await expect.poll(() => logo.hasAttribute("failed")).toBe(true);
      await settle(el);
      const fallback = logo.querySelector<HTMLElement>(':scope > .brand[slot="fallback"]')!;
      expect(fallback.textContent).toBe("Waitron");
      expect(shown(fallback)).toBe(true);
    });
  });

  it("under Dark with one image the logo sits on the plate", async () => {
    startFrom(withLogo(LIGHT));
    await atViewport(844, async () => {
      const loads = nextLogoLoad();
      const { el } = await mount({}, "dark");
      const { logo } = await loads;
      expect(logo).toBe(logoOf(el));
      expect(logo.shadowRoot!.querySelector(".box")!.hasAttribute("data-plate")).toBe(true);
    });
  });

  it("with a dark image under Dark, the dark image and no plate", async () => {
    const dark = png(90, 30);
    startFrom(withLogo(LIGHT, dark));
    await atViewport(844, async () => {
      const loads = nextLogoLoad();
      const { el } = await mount({}, "dark");
      expect(logoOf(el)!.getAttribute("dark")).toBe(dark);
      const { logo, img } = await loads;
      expect(img.getAttribute("src")).toBe(dark);
      expect(logo.shadowRoot!.querySelector(".box")!.hasAttribute("data-plate")).toBe(false);
    });
  });

  it("retries a failed venue logo while the fallback is on screen", async () => {
    startFrom(withLogo(LIGHT));
    await atViewport(844, async () => {
      const loaded = nextLogoLoad();
      const { el } = await mount();
      expect(logoOf(el)).not.toBeNull();
      const { img } = await loaded;
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        img.dispatchEvent(new Event("error"));
        await settle(el);
        expect(shown(word(el))).toBe(true);
        await vi.advanceTimersByTimeAsync(60_001);
      } finally {
        vi.useRealTimers();
      }
      await expect.poll(() => currentVenueLogo()).toMatchObject({ failed: false });
      expect(logoOf(el)!.shadowRoot!.querySelector("img")!.naturalWidth).toBeGreaterThan(0);
    });
  });

  it.each(["light", "dark"] as const)(
    "keeps the handheld fallback accessible in %s",
    async (theme) => {
      startFrom(withLogo(LIGHT));
      await atViewport(844, async () => {
        const loaded = nextLogoLoad();
        const { el, host } = await mount({}, theme);
        expect(logoOf(el)).not.toBeNull();
        await loaded;
        await expectNoA11yViolations(host);
      });
    },
  );
});
