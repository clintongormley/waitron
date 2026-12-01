import { LitElement } from "lit";
import { afterEach, describe, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { menuCover, menuCoverStyles } from "./menu-cover.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    emulateReducedTransparency: (reduced: boolean) => Promise<void>;
  }
}

class MenuCoverProbe extends LitElement {
  static override styles = menuCoverStyles;
  override render() {
    return menuCover;
  }
}
customElements.define("menu-cover-probe", MenuCoverProbe);

/** The shown cover in a host themed `theme`, and the host's page colour as red, green, blue. */
async function shownCover(theme: "light" | "dark") {
  const { el, host } = await mountWidget<MenuCoverProbe>("menu-cover-probe", {}, theme);
  const cover = el.shadowRoot!.querySelector<HTMLElement>("[data-menu-cover]")!;
  cover.hidden = false;
  return { cover, bg: channels(getComputedStyle(host).backgroundColor) };
}

/** A computed colour's red, green and blue on a 0–255 scale, and its alpha. */
function channels(colour: string): { rgb: number[]; alpha: number } {
  const srgb = colour.match(/^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/);
  if (srgb !== null)
    return {
      rgb: srgb.slice(1, 4).map((part) => Math.round(Number(part) * 255)),
      alpha: Number(srgb[4] ?? 1),
    };
  const rgb = colour.match(/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/);
  if (rgb === null) throw new Error(`unread colour ${colour}`);
  return { rgb: rgb.slice(1, 4).map(Number), alpha: Number(rgb[4] ?? 1) };
}

afterEach(async () => {
  cleanupWidgets();
  await commands.emulateReducedTransparency(false);
});

describe.each(["light", "dark"] as const)("the menu cover (%s theme)", (theme) => {
  it("veils the menu in the page's own colour at 70% with a 4px blur", async () => {
    const { cover, bg } = await shownCover(theme);
    const style = getComputedStyle(cover);
    const veil = channels(style.backgroundColor);
    expect(veil.rgb).toEqual(bg.rgb);
    expect(veil.alpha).toBeCloseTo(0.7, 2);
    expect(style.backdropFilter).toBe("blur(4px)");
  });

  it("under reduced transparency, veils at 85% with no blur", async () => {
    await commands.emulateReducedTransparency(true);
    expect(matchMedia("(prefers-reduced-transparency: reduce)").matches).toBe(true);
    const { cover, bg } = await shownCover(theme);
    const style = getComputedStyle(cover);
    const veil = channels(style.backgroundColor);
    expect(veil.rgb).toEqual(bg.rgb);
    expect(veil.alpha).toBeCloseTo(0.85, 2);
    expect(style.backdropFilter).toBe("none");
  });
});

it("the dark theme's veil is its dark page colour, never white", async () => {
  const { cover } = await shownCover("dark");
  expect(channels(getComputedStyle(cover).backgroundColor).rgb).toEqual([16, 18, 22]);
});

it("follows a venue theme's page colour written on the theme root", async () => {
  const { el, host } = await mountWidget<MenuCoverProbe>("menu-cover-probe", {}, "light");
  host.style.setProperty("--wt-color-bg", "#336699");
  const cover = el.shadowRoot!.querySelector<HTMLElement>("[data-menu-cover]")!;
  cover.hidden = false;
  expect(channels(getComputedStyle(cover).backgroundColor).rgb).toEqual([51, 102, 153]);
});
