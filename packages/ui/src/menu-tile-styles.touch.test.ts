/// <reference types="@vitest/browser-playwright" />
import { expect, test } from "vitest";
import { cdp, commands } from "vitest/browser";
import { applyTokens } from "@waitron/ui-core/tokens";
import "./components/wt-button.js";
import { menuTilePaint, menuTileStyles } from "./menu-tile-styles.js";
import { tap, centre } from "./touch-tap.test-helpers.js";

test("a tapped painted tile keeps its resting border on touch", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  try {
    applyTokens(host);
    const root = host.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [menuTileStyles.styleSheet!];
    const tile = document.createElement("wt-button");
    tile.className = "tile";
    tile.setAttribute("data-painted", "");
    tile.style.cssText = menuTilePaint("blue")!;
    tile.textContent = "Soup";
    root.append(tile);
    await tile.updateComplete;
    const button = tile.shadowRoot!.querySelector("button")!;
    const resting = getComputedStyle(button).borderColor;
    expect(matchMedia("(hover: hover)").matches).toBe(false);
    await tap(cdp(), centre(button.getBoundingClientRect()));
    await expect.poll(() => button.matches(":hover")).toBe(true);
    await expect.poll(() => button.matches(":active")).toBe(false);
    expect(getComputedStyle(button).borderColor).toBe(resting);
  } finally {
    host.remove();
    await commands.parkPointer();
  }
});
