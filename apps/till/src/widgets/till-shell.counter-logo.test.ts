import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import {
  applyTokens,
  applyVenueTheme,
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
  COUNTER_LOGO as LOGO,
  mountWidget,
  QUIET_COUNTER as QUIET,
} from "./test-helpers.js";
import "./till-shell.js";
import type { TillShell } from "./till-shell.js";

const WIDE = png(160, 40);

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

const mount = (props: Partial<TillShell>, theme?: "light" | "dark") =>
  mountWidget<TillShell>("till-shell", props, theme);

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function settle(el: TillShell): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await frame();
    await el.updateComplete;
  }
}

async function atViewport(width: number, height: number, run: () => Promise<void>): Promise<void> {
  const before = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(width, height);
  await frame();
  try {
    await run();
  } finally {
    await page.viewport(before.width, before.height);
  }
}

const head = (el: TillShell) => el.shadowRoot!.querySelector<HTMLElement>(".head")!;
const logoOf = (el: TillShell) =>
  head(el)?.querySelector<WtVenueLogo>(":scope > wt-venue-logo") ?? null;

function shown(el: TillShell): boolean {
  const box = logoOf(el);
  return (
    box !== null &&
    box.checkVisibility({ visibilityProperty: true }) &&
    box.parentElement === head(el) &&
    head(el).firstElementChild === box
  );
}

/** Mounts `props` with `logo` stored and waits for its image to load. */
async function mountWithLogo(props: Partial<TillShell>, logo = LOGO): Promise<TillShell> {
  const loaded = nextLogoLoad();
  startFrom(withLogo(logo));
  const { el } = await mount(props);
  await loaded;
  await settle(el);
  return el;
}

beforeEach(() => {
  applyTokens(document.documentElement);
});

afterEach(() => {
  cleanupWidgets();
  localStorage.removeItem(VENUE_THEME_STORAGE_KEY);
  startVenueTheme(document.documentElement, { fetchImpl: rejecting });
});

describe("the venue logo in a cash register's bar", () => {
  it("with no venue logo, the counter bar draws no logo and no word", async () => {
    startFrom(FIXTURE_ANSWER);
    await atViewport(1280, 800, async () => {
      const { el } = await mount(QUIET);
      await settle(el);
      expect(logoOf(el)).toBeNull();
      expect(el.shadowRoot!.querySelector(".brand")).toBeNull();
    });
  });

  it("while the theme has not answered, the counter bar draws nothing in the logo's place", async () => {
    startFrom(null);
    await atViewport(1280, 800, async () => {
      const { el } = await mount(QUIET);
      await settle(el);
      expect(logoOf(el)).toBeNull();
      expect(head(el)).toBeNull();
    });
  });

  it("keeps the logo above Counter, 32 px tall and named by the legal name", async () => {
    await atViewport(1280, 800, async () => {
      const el = await mountWithLogo(QUIET);
      expect(shown(el)).toBe(true);
      const box = logoOf(el)!;
      expect(box.getAttribute("size")).toBe("bar");
      expect(box.getAttribute("alt")).toBe(QUIET.legalName);
      const img = box.shadowRoot!.querySelector("img")!.getBoundingClientRect();
      expect(Math.abs(img.width - 96)).toBeLessThanOrEqual(1);
      expect(Math.abs(img.height - 32)).toBeLessThanOrEqual(1);
      expect(img.bottom).toBeLessThanOrEqual(
        el.shadowRoot!.querySelector("main")!.getBoundingClientRect().top,
      );
      expect(el.shadowRoot!.querySelector(".brand")).toBeNull();
      expect(box.childElementCount).toBe(0);
      el.legalName = "New legal name";
      await el.updateComplete;
      expect(box.getAttribute("alt")).toBe("New legal name");
    });
  });

  it("a wide logo is drawn at most 128 px wide", async () => {
    await atViewport(1280, 800, async () => {
      const el = await mountWithLogo(QUIET, WIDE);
      const img = logoOf(el)!.shadowRoot!.querySelector("img")!.getBoundingClientRect();
      expect(Math.abs(img.width - 128)).toBeLessThanOrEqual(1);
      expect(Math.abs(img.height - 32)).toBeLessThanOrEqual(1);
    });
  });

  it("a logo that has not loaded takes no room and moves nothing", async () => {
    startFrom(null);
    await atViewport(1280, 800, async () => {
      const { el } = await mount(QUIET);
      await settle(el);
      const hold = (event: Event) => event.stopImmediatePropagation();
      applyVenueTheme(withLogo(LOGO));
      await el.updateComplete;
      const box = head(el).querySelector<WtVenueLogo>(":scope > .counter-logo")!;
      await box.updateComplete;
      const root = box.shadowRoot!;
      root.addEventListener("load", hold, { capture: true });
      try {
        await settle(el);
        expect(head(el).getBoundingClientRect().height).toBe(0);
        expect(box.getBoundingClientRect().width).toBe(0);
      } finally {
        root.removeEventListener("load", hold, { capture: true });
      }
      const loaded = nextLogoLoad();
      applyVenueTheme(withLogo(png(121, 40), null, "logo-hash-2"));
      await loaded;
      await settle(el);
      expect(shown(el)).toBe(true);
    });
  });
});

describe("a cash register's logo that fails, and under Dark", () => {
  const image = (el: TillShell) => logoOf(el)!.shadowRoot!.querySelector("img")!;

  it("a logo that cannot load takes no room, draws no word and no gap", async () => {
    await atViewport(1280, 800, async () => {
      startFrom(withLogo("/no-such.png"));
      const { el } = await mount(QUIET);
      await expect.poll(() => logoOf(el)?.hasAttribute("failed")).toBe(true);
      await settle(el);
      expect(shown(el)).toBe(false);
      expect(head(el).querySelector(".brand")).toBeNull();
      expect(head(el).getBoundingClientRect().height).toBe(0);
    });
  });

  it("a failed logo is tried again after 60 s and drawn once it loads", async () => {
    await atViewport(1280, 800, async () => {
      const el = await mountWithLogo(QUIET);
      expect(shown(el)).toBe(true);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        image(el).dispatchEvent(new Event("error"));
        await settle(el);
        expect(shown(el)).toBe(false);
        expect(currentVenueLogo()).toMatchObject({ failed: true });
        await vi.advanceTimersByTimeAsync(60_001);
      } finally {
        vi.useRealTimers();
      }
      await expect.poll(() => currentVenueLogo()).toMatchObject({ failed: false });
      await expect.poll(() => shown(el)).toBe(true);
    });
  });

  it("the shell keeps no timer of its own for a counter's logo", async () => {
    const answer = withLogo(LOGO);
    startFrom(answer);
    reportVenueLogoFailure(answer.logo);
    await atViewport(1280, 800, async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        const { el } = await mount(QUIET);
        expect(logoOf(el)).not.toBeNull();
        await expect.poll(() => currentVenueLogo()).toMatchObject({ failed: false });
        await settle(el);
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it("under Dark with one image the counter's logo sits on the plate", async () => {
    startFrom(withLogo(LOGO));
    await atViewport(1280, 800, async () => {
      const loads = nextLogoLoad();
      const { el } = await mount(QUIET, "dark");
      const { logo } = await loads;
      expect(logo).toBe(logoOf(el));
      expect(logo.shadowRoot!.querySelector(".box")!.hasAttribute("data-plate")).toBe(true);
    });
  });

  it("with a dark image under Dark, the counter's logo draws the dark image and no plate", async () => {
    const dark = png(90, 30);
    startFrom(withLogo(LOGO, dark));
    await atViewport(1280, 800, async () => {
      const loads = nextLogoLoad();
      const { el } = await mount(QUIET, "dark");
      expect(logoOf(el)!.getAttribute("dark")).toBe(dark);
      const { logo, img } = await loads;
      expect(logo).toBe(logoOf(el));
      expect(img.getAttribute("src")).toBe(dark);
      expect(logo.shadowRoot!.querySelector(".box")!.hasAttribute("data-plate")).toBe(false);
    });
  });
});
