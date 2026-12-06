import { html, nothing, render } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { applyTokens } from "@waitron/ui-core/tokens";
import { baseStyles } from "./base-styles.js";
import { currentContentLanguages, setContentLanguages } from "./content-languages.js";
import { menuPath, menuPathStyles } from "./menu-path.js";
import "./components/wt-input.js";
import {
  menuDishFace,
  menuGrid,
  menuHome,
  menuHomeStyles,
  menuSectionTile,
  menuTileClock,
} from "./menu-tiles.js";
import { menuTilePaint, menuTileStyles } from "./menu-tile-styles.js";

const originalLanguages = currentContentLanguages();
let host: HTMLElement | undefined;

afterEach(() => {
  host?.remove();
  host = undefined;
  setContentLanguages(originalLanguages);
});

function menuRoot(): ShadowRoot {
  host = document.createElement("div");
  document.body.append(host);
  applyTokens(host);
  const root = host.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [baseStyles, menuTileStyles, menuHomeStyles, menuPathStyles].map(
    (style) => style.styleSheet!,
  );
  return root;
}

async function drawTile(width: number): Promise<HTMLElement> {
  await page.viewport(width, 800);
  const root = menuRoot();
  render(
    menuHome(
      "menu_first",
      { menu: "Full menu", shortcuts: "Shortcuts" },
      [],
      [html`<div class="tile">${menuDishFace({ name: "Bravas", price: "€5.00" })}</div>`],
    ),
    root,
  );
  return root.querySelector<HTMLElement>(".tile")!;
}

it("keeps the vacant shortcut slot and divides the menu from shortcuts", () => {
  const root = menuRoot();
  const open = vi.fn();
  const labels = { menu: "Full menu", shortcuts: "Shortcuts" };
  const members = [menuSectionTile("Drinks", "Section", undefined, "Filtered out")];
  render(
    menuHome("home_first", labels, [nothing, menuSectionTile("Coffee", "Section", open)], members),
    root,
  );
  expect(root.querySelector('[data-region="shortcuts"] .slot')?.getAttribute("aria-hidden")).toBe(
    "true",
  );
  const divider = root.querySelector('[data-region="structure"] .divider')!;
  expect(divider.textContent).toBe("Full menu");
  expect(page.getByRole("region", { name: "Full menu" }).element()).toBe(divider.parentElement);
  expect(getComputedStyle(divider).display).toBe("flex");
  expect(getComputedStyle(divider, "::before").borderBlockStartWidth).toBe("1px");
  expect(getComputedStyle(divider, "::after").borderBlockStartWidth).toBe("1px");
  expect(root.querySelector('[data-region="shortcuts"] .divider')).toBeNull();
  expect(root.querySelector('[data-region="shortcuts"] .kind')).toBeNull();
  expect(root.querySelector('[data-region="shortcuts"] [data-filtered]')).toBeNull();
  expect(root.querySelector('[data-kind="section"][disabled] .kind')?.textContent).toBe(
    "Filtered out",
  );
  root.querySelector<HTMLElement>('[data-region="shortcuts"] .tile')!.click();
  expect(open).toHaveBeenCalledOnce();
  render(menuHome("menu_first", labels, [], members, html`<button>Add shortcuts</button>`), root);
  expect(
    root.querySelector('[data-region="shortcuts"] .grid[data-editing] button')?.textContent,
  ).toBe("Add shortcuts");
  expect(root.querySelector('[data-region="structure"] .grid[data-editing]')).toBeNull();
});

it("keeps a partly populated menu without drawing a row of empty shortcuts", () => {
  const root = menuRoot();
  render(
    menuHome(
      "home_first",
      { menu: "Full menu", shortcuts: "Shortcuts" },
      [nothing, nothing],
      [nothing, menuSectionTile("Drinks", "Section", () => {})],
    ),
    root,
  );
  expect(page.getByRole("region", { name: "Shortcuts" }).query()).toBeNull();
  const menu = page.getByRole("region", { name: "Full menu" }).element();
  expect(menu.querySelector(".name")?.textContent).toBe("Drinks");
  expect(menu.querySelector("h2")).toBeNull();
  expect(menu.querySelector(".grid")?.hasAttribute("data-editing")).toBe(false);
});

it("shows the configured shortcuts alone when the menu has no orderable dish", () => {
  const root = menuRoot();
  render(
    menuHome(
      "home_first",
      { menu: "Full menu", shortcuts: "Shortcuts" },
      [menuSectionTile("Coffee", "Section", () => {})],
      [nothing],
    ),
    root,
  );
  expect(page.getByRole("region", { name: "Full menu" }).query()).toBeNull();
  expect(
    page.getByRole("region", { name: "Shortcuts" }).element().querySelector(".name")?.textContent,
  ).toBe("Coffee");
});

it("renders the menu's search and path with their supplied words and actions", async () => {
  const root = menuRoot();
  host!.style.setProperty("--wt-color-surface", "rgb(4, 32, 54)");
  const search = vi.fn();
  const goHome = vi.fn();
  const goDrinks = vi.fn();
  render(
    html`<div data-menu-head>
      <div data-region="search">
        <wt-input
          type="search"
          variant="outlined"
          name="menu-search"
          value="Tea"
          placeholder="Search the menu"
          clear-label="Clear search"
          @wt-change=${search}
        ></wt-input>
      </div>
      ${menuPath(goHome, [{ name: "Drinks", open: goDrinks }], "Tea", { landmark: "Menu path", home: "Home" }, true)}
    </div>`,
    root,
  );
  const field = root.querySelector("wt-input")!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("input")!;
  expect(input.value).toBe("Tea");
  expect(input.placeholder).toBe("Search the menu");
  expect(getComputedStyle(field.shadowRoot!.querySelector('[part="field"]')!).backgroundColor).toBe(
    "rgb(4, 32, 54)",
  );
  input.value = "Mint";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  expect(search.mock.calls[0]?.[0].detail.value).toBe("Mint");
  const path = root.querySelector<HTMLElement>('nav[aria-label="Menu path"][inert]')!;
  const location = path.querySelector('[aria-current="location"]')!;
  expect(location.textContent).toBe("Tea");
  expect(location.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  path.inert = false;
  const [home, drinks] = path.querySelectorAll("wt-button");
  expect(home?.getAttribute("aria-label")).toBe("Home");
  home!.click();
  drinks!.click();
  expect(goHome).toHaveBeenCalledOnce();
  expect(goDrinks).toHaveBeenCalledOnce();
});

describe("menu tile styles", () => {
  it.each([
    { width: 390, height: 76 },
    { width: 720, height: 84 },
  ])("draws a tile $height px tall at $width px", async ({ width, height }) => {
    setContentLanguages({ defaultLanguage: "es", languages: ["en", "es"] });
    const tile = await drawTile(width);
    expect(tile.getBoundingClientRect().height).toBe(height);
    expect(
      (tile.getRootNode() as ShadowRoot).querySelector('[data-region="shortcuts"]'),
    ).toBeNull();
    expect(tile.querySelector(".name")?.getAttribute("lang")).toBe("es");
  });

  it("keeps room at the grid's top and end for a corner count", async () => {
    const grid = (await drawTile(390)).parentElement!;
    const style = getComputedStyle(grid);
    expect(style.paddingTop).toBe("8px");
    expect(style.paddingRight).toBe("8px");
    expect(style.rowGap).toBe("8px");
  });
});

describe("menuTilePaint", () => {
  it("uses the fill and text tokens for a named colour", () => {
    expect(menuTilePaint("blue")).toBe(
      "--tile-fill:var(--wt-color-palette-blue);--tile-ink:var(--wt-color-on-palette-blue)",
    );
  });

  it.each([null, undefined, "", "#256bb1", "chartreuse"])(
    "paints nothing for %j, which a tile draws neutral",
    (color) => {
      expect(menuTilePaint(color)).toBeUndefined();
    },
  );
});

function tokenIn(root: ShadowRoot, property: "color" | "backgroundColor", value: string) {
  const probe = document.createElement("span");
  probe.style[property] = value;
  root.append(probe);
  const out = getComputedStyle(probe)[property];
  probe.remove();
  return out;
}

describe.each(["light", "dark"] as const)("last orders on a tile (%s)", (theme) => {
  async function drawLastOrders() {
    await page.viewport(390, 800);
    const root = menuRoot();
    host!.setAttribute("data-theme", theme);
    const dish = (name: string, state?: "clock" | "stopped", color?: string) =>
      html`<wt-button
        class="tile"
        data-kind="product"
        data-last-orders=${state ?? nothing}
        ?data-painted=${color !== undefined}
        style=${color === undefined ? nothing : menuTilePaint(color)!}
        >${menuDishFace({
          name,
          price: "€5.00",
          before: state === undefined ? nothing : menuTileClock(),
          after:
            state === undefined
              ? undefined
              : html`<span class="last-orders-words">, Kitchen closed</span>`,
        })}</wt-button
      >`;
    render(
      menuGrid(
        html`${dish("Bravas", "clock")}${dish("Squid", "stopped")}
        ${dish("Prawns", "stopped", "blue")}${dish("Toast")}
        ${menuSectionTile("Mains", "Section", () => {}, undefined, true)}
        ${menuSectionTile("Desserts", "Section", () => {})}`,
      ),
      root,
    );
    const tiles = [...root.querySelectorAll<HTMLElement>("wt-button.tile")];
    await Promise.all(
      tiles.map(
        (tile) => (tile as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete,
      ),
    );
    const named = (name: string) =>
      tiles.find((tile) => tile.querySelector(".name")!.textContent === name)!;
    const face = (name: string) => named(name).shadowRoot!.querySelector("button")!;
    const clock = (name: string) => named(name).querySelector<HTMLElement>("wt-icon.last-orders");
    return { root, named, face, clock };
  }

  it("paints the clock in a dish's top corner, or a section's when asked, full ink while counting and muted once stopped, and fades a stopped dish", async () => {
    const { root, named, face, clock } = await drawLastOrders();
    const token = (property: "color" | "backgroundColor", name: string) =>
      tokenIn(root, property, `var(--wt-color-${name})`);
    const icon = clock("Bravas")!;
    expect(icon.getAttribute("name")).toBe("clock");
    expect(icon.getAttribute("aria-hidden")).toBe("true");
    const box = icon.getBoundingClientRect();
    expect([box.width, box.height]).toEqual([14, 14]);
    const tile = named("Bravas").getBoundingClientRect();
    expect(box.left - tile.left).toBeLessThan(8);
    expect(box.top - tile.top).toBeLessThan(8);
    expect(box.right).toBeLessThanOrEqual(
      named("Bravas").querySelector(".name")!.getBoundingClientRect().left + 1,
    );
    expect(clock("Toast")).toBeNull();
    expect(getComputedStyle(face("Bravas")).color).toBe(token("color", "text"));
    for (const [dish, border, text, clockInk] of [
      ["Bravas", "border", undefined, "text"],
      ["Squid", "border", "text-muted", "text-muted"],
      ["Prawns", "palette-blue", "text-muted", "text-muted"],
    ] as const) {
      const look = getComputedStyle(face(dish));
      expect(look.backgroundColor, dish).toBe(token("backgroundColor", "surface"));
      expect(look.borderTopColor, dish).toBe(token("color", border));
      expect(look.opacity, dish).toBe("1");
      expect(face(dish).disabled, dish).toBe(false);
      expect(getComputedStyle(clock(dish)!).color, dish).toBe(token("color", clockInk));
      expect(
        named(dish).querySelector(".last-orders-words")!.getBoundingClientRect().width,
        dish,
      ).toBe(1);
      if (text !== undefined)
        for (const part of [".name", ".price"])
          expect(getComputedStyle(named(dish).querySelector(part)!).color, dish + part).toBe(
            token("color", text),
          );
    }
    expect(named("Mains").getAttribute("data-last-orders")).toBe("clock");
    expect(clock("Mains")?.getAttribute("name")).toBe("clock");
    expect(getComputedStyle(clock("Mains")!).color).toBe(token("color", "text"));
    expect(named("Mains").querySelector('wt-icon[name="menu-section"]')).not.toBeNull();
    expect(named("Desserts").hasAttribute("data-last-orders")).toBe(false);
    expect(clock("Desserts")).toBeNull();
  });
});
