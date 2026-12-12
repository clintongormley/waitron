import { page, userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { registerIcons } from "@waitron/ui";
import "@waitron/ui/src/components/wt-input.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { MenuStructureTable } from "./menu-structure-table.js";
import type { Product } from "../api/client.js";
import type { CategorySummary } from "../api/catalog-api.js";
import type { MenuStructureNode } from "../api/menu-api.js";
import { DASHBOARD_ICONS } from "../icons.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";

registerIcons(DASHBOARD_ICONS);
afterEach(cleanupWidgets);

const product = (id: string, name: string, image: string | null = null) =>
  ({ id, name, image }) as Product;

const products = [
  product("p-lager", "Lager"),
  product("p-burger", "Burger", "burger.webp"),
  product("p-rioja", "Rioja"),
];

const section = (
  memberId: string,
  sectionId: string,
  internalName: string,
  children: MenuStructureNode[],
  includedMenuId?: string,
): MenuStructureNode => ({
  memberId,
  ref: { kind: "section", sectionId },
  internalName,
  ownerMenuId: includedMenuId ?? "menu-lunch",
  ...(includedMenuId
    ? { includedMenuId, folder: { showAsFolder: true, overrides: { color: "amber" } } }
    : {}),
  children,
});

const productNode = (memberId: string, productId: string): MenuStructureNode => ({
  memberId,
  ref: { kind: "product", productId },
});

const nodes: MenuStructureNode[] = [
  productNode("m-burger", "p-burger"),
  section("m-drinks", "s-drinks", "Drinks", [
    productNode("m-lager", "p-lager"),
    section("m-beer", "s-beer", "Beer", [productNode("m-lager-2", "p-lager")]),
  ]),
  section(
    "included-wine",
    "wine-root",
    "Wines",
    [
      section("wine-red", "red-wines", "Red wines", [productNode("wine-rioja", "p-rioja")]),
      productNode("wine-lager", "p-lager"),
    ],
    "wine",
  ),
];

const states = [
  "closed",
  "open",
  "current",
  "menu open",
  "root menu open",
  "empty",
  "included menu open",
  "included shown directly",
  "busy",
  "coloured root",
] as const;

const MENU_OF: Partial<Record<(typeof states)[number], string>> = {
  "menu open": "actions-m-drinks",
  "root menu open": "actions-root",
  "included menu open": "actions-included-wine",
  "included shown directly": "actions-included-wine",
};

const shownDirectly = nodes.map((node) =>
  node.includedMenuId ? { ...node, folder: { showAsFolder: false, overrides: {} } } : node,
);

describe.each(["light", "dark"] as const)("menu structure table (%s)", (theme) => {
  it("A461 flat matches and expanded sections render accessibly", async () => {
    const { el, host } = await mountWidget<MenuStructureTable>(
      "dashboard-menu-structure-table",
      { nodes, products, menuName: "Lunch Menu", search: "Drinks", selecting: true },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const result = table.shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="m-drinks"]')!;
    expect(result.getAttribute("aria-expanded")).toBe("false");
    await expectNoA11yViolations(host);
    result.querySelector<HTMLButtonElement>(".row-activate")!.click();
    await table.updateComplete;
    expect(table.shadowRoot!.querySelector('tr[data-row-key="m-drinks/m-lager"]')).not.toBeNull();
    await expectNoA11yViolations(host);
    el.search = "rioja";
    await el.updateComplete;
    await table.updateComplete;
    expect(
      table.shadowRoot!.querySelector(
        'tr[data-row-key="included-wine/wine-red/wine-rioja"] [part~="read-only"]',
      ),
    ).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it.each(states)("renders %s accessibly", async (state) => {
    const { el, host } = await mountWidget<MenuStructureTable>(
      "dashboard-menu-structure-table",
      {
        nodes: state === "included shown directly" ? shownDirectly : state === "empty" ? [] : nodes,
        sectionEditHref: (id) => `/menus/menu/menu-lunch/view/structure/edit-section/${id}`,
        products,
        menuName: "Lunch Menu",
        current: state === "current" ? ["m-drinks", "m-beer"] : [],
        busy: state === "busy",
        menuColor: state === "coloured root" ? "sky" : null,
      },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    for (let round = 0; round < 3; round++) await table.updateComplete;
    const inTable = (selector: string) => table.shadowRoot!.querySelector<HTMLElement>(selector)!;
    if (state === "open" || state === "busy") {
      for (const key of ["m-drinks", "included-wine", "included-wine/wine-red"]) {
        inTable(`tr[data-row-key="${key}"] .row-activate`).click();
        await table.updateComplete;
      }
    }
    const menuTest = MENU_OF[state];
    if (menuTest) {
      const menu = inTable(`[data-test="${menuTest}"]`) as HTMLElementTagNameMap["wt-row-actions"];
      await menu.updateComplete;
      menu.show();
      expect(menu.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
      if (state === "menu open") {
        expect(menu.querySelector('a[href][data-test="edit-m-drinks"]')).not.toBeNull();
        expect(inTable('a[href][data-test="color-m-drinks"]')).not.toBeNull();
      }
      if (state === "included menu open")
        expect(menu.querySelector('a[href][data-test="source-included-wine"]')).not.toBeNull();
      if (state.startsWith("included"))
        expect(menu.querySelector('[data-test="edit-included-wine"]')).not.toBeNull();
      if (state === "root menu open")
        expect(menu.querySelector('[data-test="new-section-top"]')).not.toBeNull();
    }
    if (state === "empty") {
      expect(table.shadowRoot!.querySelector(".empty .message")!.textContent!.trim()).toBe(
        t("menus.structure_empty"),
      );
      expect(el.shadowRoot!.querySelector('[data-test="new-section-empty"]')).not.toBeNull();
    }
    if (state === "included shown directly" || state === "closed") {
      const note = inTable('[data-test="folder-setting-included-wine"]');
      expect(note.textContent!.trim()).toBe(
        t(state === "closed" ? "menus.include_as_folder" : "menus.include_direct"),
      );
    }
    if (state === "coloured root") {
      const swatch = inTable('tr[data-row-key="root"] [part~="color-swatch"]');
      expect(swatch.style.getPropertyValue("--product-media-color")).toBe(
        "var(--wt-color-palette-sky)",
      );
      expect(inTable('[data-test="count-root"]').textContent!.trim()).toBe(
        `${t("menus.section_count").replace("{count}", "3")}, ${t("folders.product_count").replace("{count}", "3")}`,
      );
    }
    await expectNoA11yViolations(host);
  });

  it.each(["a match", "no match"])(
    "renders accessibly with a search typed in its slotted box, finding %s",
    async (found) => {
      const term = found === "a match" ? "lager" : "zzz";
      const { el, host } = await mountWidget<MenuStructureTable>(
        "dashboard-menu-structure-table",
        { nodes, products, menuName: "Lunch Menu", search: term },
        theme,
      );
      const box = document.createElement("wt-input");
      box.slot = "toolbar-search";
      box.setAttribute("name", "structure-search");
      box.setAttribute("type", "search");
      box.setAttribute("label", t("menus.search_structure"));
      box.value = term;
      el.append(box);
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      for (let round = 0; round < 3; round++) {
        await el.updateComplete;
        await table.updateComplete;
        await box.updateComplete;
      }
      expect(box.getBoundingClientRect().width).toBeGreaterThan(0);
      const keys = [
        ...table.shadowRoot!.querySelectorAll<HTMLElement>("tbody tr[data-row-key]"),
      ].map((tr) => tr.dataset.rowKey);
      if (found === "a match") expect(keys).toContain("m-drinks/m-beer/m-lager-2");
      else expect(keys).toEqual([]);
      await expectNoA11yViolations(host);
    },
  );

  it("renders accessibly selecting, with rows ticked, open sections, and read-only rows without a box", async () => {
    const { el, host } = await mountWidget<MenuStructureTable>(
      "dashboard-menu-structure-table",
      {
        nodes,
        products,
        menuName: "Lunch Menu",
        selecting: true,
        selected: ["m-burger", "m-drinks/m-lager"],
      },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    for (let round = 0; round < 3; round++) await table.updateComplete;
    for (const key of ["m-drinks", "included-wine"]) {
      table
        .shadowRoot!.querySelector<HTMLElement>(`tr[data-row-key="${key}"] .row-activate`)!
        .click();
      await table.updateComplete;
    }
    const box = (key: string) =>
      table.shadowRoot!.querySelector<HTMLInputElement>(`[data-test="select-${key}"]`);
    expect(box("m-drinks/m-lager")!.checked).toBe(true);
    expect(box("included-wine")).not.toBeNull();
    expect(box("included-wine/wine-lager")).toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders accessibly with a product row's Edit product menu and an unavailable dish", async () => {
    const { el, host } = await mountWidget<MenuStructureTable>(
      "dashboard-menu-structure-table",
      {
        nodes,
        products: products.map((p) => ({ ...p, available: p.id !== "p-lager" })),
        menuName: "Lunch Menu",
      },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    for (let round = 0; round < 3; round++) await table.updateComplete;
    const inTable = (selector: string) => table.shadowRoot!.querySelector<HTMLElement>(selector)!;
    inTable('tr[data-row-key="m-drinks"] .row-activate').click();
    await table.updateComplete;
    expect(
      inTable(
        'tr[data-row-key="m-drinks/m-lager"] [part~="structure-unavailable"]',
      ).textContent?.trim(),
    ).toBe(t("product.unavailable_badge"));
    expect(
      table.shadowRoot!.querySelector(
        'tr[data-row-key="m-burger"] [part~="structure-unavailable"]',
      ),
    ).toBeNull();
    const menu = inTable(
      '[data-test="actions-m-burger"]',
    ) as HTMLElementTagNameMap["wt-row-actions"];
    await menu.updateComplete;
    menu.show();
    expect(menu.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
    expect(menu.querySelector('a[href][data-test="edit-product-m-burger"]')).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders accessibly with colour swatches, a product's own, its category's and none, and a section's", async () => {
    const categories: CategorySummary[] = [
      { id: "c-drinks", name: "Drinks", parentId: null, color: "blue" },
    ];
    const painted = [
      { ...product("p-lager", "Lager"), color: null, categoryId: "c-drinks" },
      { ...product("p-burger", "Burger", "burger.webp"), color: "red", categoryId: null },
      { ...product("p-rioja", "Rioja"), color: null, categoryId: null },
    ] as Product[];
    const paintedNodes = nodes.map<MenuStructureNode>((node) =>
      node.memberId === "m-drinks" ? { ...node, color: "orange" } : node,
    );
    const before = { width: window.innerWidth, height: window.innerHeight };
    // At 440px or less the tree hides every swatch, so the link could not take focus.
    await page.viewport(1280, 900);
    try {
      const { el, host } = await mountWidget<MenuStructureTable>(
        "dashboard-menu-structure-table",
        { nodes: paintedNodes, products: painted, categories, menuName: "Lunch Menu" },
        theme,
      );
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      for (let round = 0; round < 3; round++) await table.updateComplete;
      await expect.poll(() => table.hasAttribute("narrow")).toBe(false);
      for (const key of ["m-drinks", "included-wine", "included-wine/wine-red"]) {
        table
          .shadowRoot!.querySelector<HTMLElement>(`tr[data-row-key="${key}"] .row-activate`)!
          .click();
        await table.updateComplete;
      }
      expect(table.shadowRoot!.querySelectorAll('[part~="color-swatch"]').length).toBe(9);
      await expectNoA11yViolations(host);
      const link = table.shadowRoot!.querySelector<HTMLAnchorElement>(
        'a[data-test="color-m-burger"]',
      )!;
      expect(link.getAttribute("aria-label")).toBe(
        t("product.edit_named").replace("{name}", "Burger"),
      );
      await userEvent.tab();
      link.focus();
      expect(table.shadowRoot!.activeElement).toBe(link);
      expect(getComputedStyle(link).outlineStyle).not.toBe("none");
      await expectNoA11yViolations(host);
    } finally {
      await page.viewport(before.width, before.height);
    }
  });

  it("renders accessibly mid-drag, with the dragged row faded, the ghost and the gap", async () => {
    const { el, host } = await mountWidget<MenuStructureTable>(
      "dashboard-menu-structure-table",
      { nodes, products, menuName: "Lunch Menu", current: ["m-drinks"] },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    for (let round = 0; round < 3; round++) await table.updateComplete;
    const at = (target: Element, type: string, over: Element = target) => {
      const box = over.getBoundingClientRect();
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          composed: true,
          pointerId: 1,
          clientX: box.x + 8,
          clientY: box.y + box.height / 2,
        }),
      );
    };
    const grip = table.shadowRoot!.querySelector('[data-test="drag-m-burger"]')!;
    const over = table.shadowRoot!.querySelector('tr[data-row-key="m-drinks"] [data-test="name"]')!;
    at(grip, "pointerdown");
    at(grip, "pointermove", over);
    await el.updateComplete;
    await table.updateComplete;
    await expectNoA11yViolations(host);
    at(grip, "pointercancel", over);
  });

  it("renders accessibly mid-drag over a closed section a drop would go into", async () => {
    const { el, host } = await mountWidget<MenuStructureTable>(
      "dashboard-menu-structure-table",
      { nodes, products, menuName: "Lunch Menu", current: ["m-drinks"] },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    for (let round = 0; round < 3; round++) await table.updateComplete;
    const grip = table.shadowRoot!.querySelector('[data-test="drag-m-burger"]')!;
    const beer = table.shadowRoot!.querySelector('tr[data-row-key="m-drinks/m-beer"]')!;
    const move = (type: string, over: Element = beer) => {
      const box = over.getBoundingClientRect();
      grip.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          composed: true,
          pointerId: 1,
          clientX: box.x + 8,
          clientY: box.y + box.height / 2,
        }),
      );
    };
    move("pointerdown", grip);
    move("pointermove");
    await el.updateComplete;
    await table.updateComplete;
    expect(beer.querySelector("td")!.part.contains("drop-target")).toBe(true);
    expect([...beer.querySelectorAll("td")].every((cell) => cell.part.contains("drop-into"))).toBe(
      true,
    );
    await expectNoA11yViolations(host);
    move("pointercancel");
  });

  it("renders accessibly after a move by key, with its announcement", async () => {
    const { el, host } = await mountWidget<MenuStructureTable>(
      "dashboard-menu-structure-table",
      { nodes, products, menuName: "Lunch Menu" },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    for (let round = 0; round < 3; round++) await table.updateComplete;
    table
      .shadowRoot!.querySelector('[data-test="drag-m-burger"]')!
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }),
      );
    await el.updateComplete;
    await table.updateComplete;
    await expectNoA11yViolations(host);
  });
});

it.each(
  ["en", "es"].flatMap((locale) =>
    ["light", "dark"].flatMap((theme) => [390, 1280].map((width) => ({ locale, theme, width }))),
  ),
)(
  "A461 repeated checked paths render at $locale $theme $width",
  async ({ locale, theme, width }) => {
    const oldLocale = currentLocale();
    setLocale(locale);
    onTestFinished(() => setLocale(oldLocale));
    await page.viewport(width, 844);
    onTestFinished(() => page.viewport(1280, 844));
    expect(window.innerWidth).toBe(width);
    const drinks = section("m-drinks", "s-drinks", "Drinks", [productNode("m-lager", "p-lager")]);
    const { el, host } = await mountWidget<MenuStructureTable>(
      "dashboard-menu-structure-table",
      {
        nodes: [drinks, section("m-fav", "s-fav", "Favourites", [{ ...drinks, memberId: "copy" }])],
        products,
        menuName: "Lunch Menu",
        selecting: true,
        search: "lager",
        selected: ["m-drinks/m-lager"],
      },
      theme as "light" | "dark",
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(
      [...table.shadowRoot!.querySelectorAll<HTMLInputElement>('tbody input[type="checkbox"]')].map(
        (box) => box.checked,
      ),
    ).toEqual([true, true]);
    expect(
      [...table.shadowRoot!.querySelectorAll('[part~="search-path"]')].map(
        (span) => span.textContent,
      ),
    ).toEqual(["Drinks", "Favourites › Drinks"]);
    await expectNoA11yViolations(host);
    await page.screenshot({
      path: `__screenshots__/a461-final/repeated-${locale}-${theme}-${width}.png`,
    });
  },
);
