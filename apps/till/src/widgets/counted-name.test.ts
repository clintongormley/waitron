import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { applyTokens, baseStyles, menuTileStyles } from "@waitron/ui";
import { tillTileSizes } from "./menu-tiles.js";
import { countedNameStyles } from "./counted-name.js";

let host: HTMLElement | undefined;

afterEach(() => {
  host?.remove();
  host = undefined;
});

/** A counted tile drawn with the till's styles alone, before any count has been measured. */
async function drawCountedTile(width: number): Promise<HTMLElement> {
  await page.viewport(width, 800);
  host = document.createElement("div");
  document.body.append(host);
  applyTokens(host);
  const root = host.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [
    baseStyles.styleSheet!,
    menuTileStyles.styleSheet!,
    countedNameStyles.styleSheet!,
    tillTileSizes.styleSheet!,
  ];
  root.innerHTML = `<div class="grid"><div class="tile" data-in-order><span class="label"><span class="name">Bravas</span></span></div></div>`;
  return root.querySelector<HTMLElement>(".tile")!;
}

describe("counted name styles", () => {
  it("keeps a counted name clear of a count at its narrowest until the count is measured", async () => {
    const name = (await drawCountedTile(390)).querySelector<HTMLElement>(".name")!;
    const style = getComputedStyle(name);
    const room = getComputedStyle(name, "::before");
    // Half the phone's 16 px name size each side for "…"; beside the first line, the rest of the
    // 24 px count less the 6 px outside the tile.
    expect(style.fontSize).toBe("16px");
    expect(style.paddingInlineStart).toBe("8px");
    expect(style.paddingInlineEnd).toBe("8px");
    expect(room.float).toBe("inline-end");
    expect(room.width).toBe("10px");
    expect(room.height).toBe(`${name.getBoundingClientRect().height}px`);
  });
});
