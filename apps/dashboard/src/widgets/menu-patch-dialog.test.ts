import { editSecondName } from "./form-translations.test-fixture.js";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { applyMenuPatch } from "@waitron/menu/src/menu-patch.js";
import { LiveData } from "@waitron/dashboard-kit";
import { createLeaveCoordinator } from "@waitron/ui-core/unsaved-changes";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  currentContentLanguages,
  NavigationGuard,
  setContentLanguages,
  type NavigationLeave,
} from "@waitron/ui";
import type { FrozenExtraItem, FrozenOfferVariant, MenuDocument } from "@waitron/shared";
import "./menu-patch-dialog.js";
import type { MenuPatchDialog } from "./menu-patch-dialog.js";
import type {
  DashboardApi,
  MenuPatchResult,
  MenuPublicationsAnswer,
  LiveMenu,
} from "../api/client.js";
import { deferred } from "../testing/department-receipt-editor-fixture.js";
import { setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import {
  cleanupWidgets,
  computedColour,
  documentProduct,
  documentSection,
  menuDocument,
  mountWidget,
} from "./test-helpers.js";

const savedLanguages = currentContentLanguages();

beforeEach(() => {
  setLocale("en");
  setContentLanguages({ defaultLanguage: "en", languages: ["en", "es"] });
});
afterEach(() => {
  setLocale("es-ES");
  setContentLanguages(savedLanguages);
  cleanupWidgets();
});

function variant(id: string, name: string): FrozenOfferVariant {
  return {
    id,
    name,
    customerName: null,
    kitchenName: null,
    image: null,
    unitPrice: "2.00",
    menuPrice: null,
    unit: {} as FrozenOfferVariant["unit"],
    pricingUnit: {} as FrozenOfferVariant["pricingUnit"],
    allergens: null,
    diet: null,
    dietOverride: null,
    dietaryDeclarations: [],
  };
}

function extra(productId: string, name: string): FrozenExtraItem {
  return {
    productId,
    presentation: {} as FrozenExtraItem["presentation"],
    portion: "1",
    unit: {} as FrozenExtraItem["unit"],
    name,
    customerName: null,
    kitchenName: null,
    price: "1.00",
    maxQuantity: null,
    preselected: false,
    addAllergens: null,
    suitableFor: [],
    image: null,
  };
}

/** Starters [Soup, Salad], Drinks [Lemonade with Small and Large]; Soup offers Toppings [Bread]. */
function lunch(soupName = "Soup"): MenuDocument {
  const document = menuDocument(
    [
      documentSection("sec-starters", "Starters", [
        documentProduct("mi-soup", "p-soup"),
        documentProduct("mi-salad", "p-salad"),
      ]),
      documentSection("sec-drinks", "Drinks", [documentProduct("mi-lemonade", "p-lemonade")]),
    ],
    { "p-soup": soupName, "p-salad": "Salad", "p-lemonade": "Lemonade" },
  );
  document.offers["mi-lemonade"]!.variants = [
    variant("v-small", "Small"),
    variant("v-large", "Large"),
  ];
  document.offers["mi-soup"]!.offeredModifiers = [
    {
      kind: "extras",
      id: "l-toppings",
      name: "Toppings",
      customerName: null,
      kitchenName: null,
      minPicks: 0,
      maxPicks: null,
      items: [extra("p-bread", "Bread")],
    },
  ];
  return document;
}

function live(number = 3, document = lunch()): LiveMenu {
  return {
    versionId: `v-${number}`,
    number,
    since: "2026-10-27T09:00:00.000Z",
    document,
  };
}

function publications(
  ...editions: { date: string; time: string; state?: "queued" | "activated" | "cancelled" }[]
): MenuPublicationsAnswer {
  return {
    timeZone: "Europe/Madrid",
    live: null,
    editions: editions.map(({ state = "queued", ...local }, index) => ({
      versionId: `v-q${index}`,
      number: 10 + index,
      state,
      activatesAt: `${local.date}T07:00:00.000Z`,
      queuedAt: "2026-10-20T09:00:00.000Z",
      cancelledAt: null,
      local: { ...local, offset: "+01:00", repeated: false },
    })),
  } as MenuPublicationsAnswer;
}

const patched: MenuPatchResult = { versionId: "v-5", number: 5, requeued: [], skipped: [] };

function stubApi(overrides: Partial<Record<keyof DashboardApi, unknown>> = {}) {
  return {
    getLiveMenu: vi.fn(async () => live()),
    getMenuPublications: vi.fn(async () => publications()),
    getContentLanguages: vi.fn(async () => currentContentLanguages()),
    patchLiveMenu: vi.fn(async () => patched),
    imageLibraryRequest: vi.fn(),
    ...overrides,
  } as unknown as DashboardApi & {
    getLiveMenu: ReturnType<typeof vi.fn>;
    patchLiveMenu: ReturnType<typeof vi.fn>;
  };
}

async function flush(el: MenuPatchDialog): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

async function mount(api: DashboardApi = stubApi()): Promise<MenuPatchDialog> {
  const { el } = await mountWidget<MenuPatchDialog>("dashboard-menu-patch-dialog", {
    api,
    menuId: "menu-lunch",
    menuName: "Lunch Menu",
    open: true,
  });
  await flush(el);
  return el;
}

const modal = (el: MenuPatchDialog) => el.shadowRoot!.querySelector("wt-modal")!;

const nodes = (el: MenuPatchDialog) => [
  ...el.shadowRoot!.querySelectorAll<HTMLAnchorElement>('[data-test="tree"] a[href]'),
];

const treeLabels = (el: MenuPatchDialog) =>
  [...el.shadowRoot!.querySelectorAll('[data-test="tree"] [data-test="label"]')].map((label) =>
    label.textContent!.trim(),
  );

function node(el: MenuPatchDialog, label: string): HTMLAnchorElement {
  const found = nodes(el).find(
    (button) => button.querySelector('[data-test="label"]')!.textContent!.trim() === label,
  );
  if (found === undefined) throw new Error(`no tree item ${label}`);
  return found;
}

async function pick(el: MenuPatchDialog, label: string): Promise<void> {
  node(el, label).click();
  await el.updateComplete;
}

const form = (el: MenuPatchDialog) => el.shadowRoot!.querySelector('[data-test="form"]')!;

/** Each field in the form, by its input name; the picture by its element. */
const fieldNames = (el: MenuPatchDialog) =>
  [
    ...form(el).querySelectorAll(
      'wt-input, wt-textarea, wt-price-input, wt-combobox, dashboard-image-upload, input[type="checkbox"]',
    ),
  ].map((field) => field.getAttribute("name") ?? field.localName);

function field<K extends "wt-input" | "wt-price-input">(el: MenuPatchDialog, tag: K, name: string) {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap[K]>(`${tag}[name="${name}"]`)!;
}

async function type(
  el: MenuPatchDialog,
  tag: "wt-input" | "wt-price-input",
  name: string,
  value: string,
): Promise<void> {
  const host = field(el, tag, name);
  await userEvent.fill(page.elementLocator(host.shadowRoot!.querySelector("input")!), value);
  await el.updateComplete;
}

const changedDot = (el: MenuPatchDialog, label: string) =>
  node(el, label).querySelector('[data-test="changed"]');

const soup = { kind: "offer", menuItemId: "mi-soup" } as const;

it("names the live version's number and the menu in its heading", async () => {
  const el = await mount();
  expect(modal(el).open).toBe(true);
  expect(modal(el).heading).toBe("Patch version 3 of Lunch Menu");
});

it("lists the menu with each dish's variants, then the extras and options", async () => {
  const el = await mount();
  expect(treeLabels(el)).toEqual([
    "Starters",
    "Soup",
    "Salad",
    "Drinks",
    "Lemonade",
    "Small",
    "Large",
    "Extras and options",
    "Toppings",
    "Bread",
  ]);
  // The group is a heading, not an item to pick.
  expect(nodes(el).map((button) => button.textContent!.trim())).not.toContain("Extras and options");
});

it("narrows the tree to the items whose name matches the search, keeping their place", async () => {
  const el = await mount();
  const search = field(el, "wt-input", "menu-patch-search");
  expect(search.type).toBe("search");
  expect(search.placeholder).toBe("Search dishes, extras and sections");
  await type(el, "wt-input", "menu-patch-search", "LEMON");
  expect(treeLabels(el)).toEqual(["Drinks", "Lemonade", "Small", "Large"]);
  await type(el, "wt-input", "menu-patch-search", "bre");
  expect(treeLabels(el)).toEqual(["Extras and options", "Toppings", "Bread"]);
  await type(el, "wt-input", "menu-patch-search", "nothing like it");
  expect(treeLabels(el)).toEqual([]);
  expect(
    el.shadowRoot!.querySelector(".empty-read-message[role=status]")!.textContent!.trim(),
  ).toBe("No items match the search.");
  expect(getComputedStyle(el.shadowRoot!.querySelector(".empty-read-message")!).textAlign).toBe(
    "center",
  );
});

it("finds a name whatever its accents", async () => {
  const el = await mount(
    stubApi({ getLiveMenu: vi.fn(async () => live(3, lunch("Crème brûlée"))) }),
  );
  await type(el, "wt-input", "menu-patch-search", "creme");
  expect(treeLabels(el)).toEqual(["Starters", "Crème brûlée"]);
});

/** Lunch with forty more dishes among the Starters, so the tree is taller than the dialog. */
function longLunch(): MenuDocument {
  const document = lunch();
  const starters = document.root.members[0] as Extract<
    MenuDocument["root"]["members"][number],
    { kind: "section" }
  >;
  const more = menuDocument(
    [
      documentSection(
        "sec-more",
        "More",
        Array.from({ length: 40 }, (_, index) => documentProduct(`mi-${index}`, `p-${index}`)),
      ),
    ],
    Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`p-${index}`, `Dish ${index}`])),
  );
  starters.members.push(...(more.root.members[0] as typeof starters).members);
  Object.assign(document.offers, more.offers);
  return document;
}

for (const [width, height] of [
  [1280, 900],
  [390, 844],
  [375, 667],
] as const)
  it(`brings the form of an item picked low in a long tree into view at ${width}×${height}`, async () => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, height);
    try {
      const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, longLunch())) }));
      const body = modal(el).shadowRoot!.querySelector<HTMLElement>(".body")!;
      const drinks = node(el, "Drinks");
      const inView = (element: Element) => {
        const shown = body.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        return box.top >= shown.top && box.bottom <= shown.bottom;
      };
      expect(drinks.getBoundingClientRect().top).toBeGreaterThan(
        body.getBoundingClientRect().bottom,
      );
      drinks.scrollIntoView({ block: "nearest" });
      expect(inView(drinks)).toBe(true);
      drinks.focus();
      drinks.click();
      await vi.waitFor(() => {
        const heading = form(el).querySelector("h3")!;
        expect(heading.textContent!.trim()).toBe("Drinks");
        expect(inView(heading)).toBe(true);
      });
      // Side by side, the item picked stays in view beside its form.
      if (width > 400) expect(inView(drinks)).toBe(true);
      // The tree button keeps focus, so the person can carry on through the tree.
      expect(el.shadowRoot!.activeElement).toBe(drinks);
    } finally {
      await page.viewport(before.width, before.height);
    }
  });

it("scrolls only the form on a wide patch, keeps search and tree in place, and stacks after resize", async () => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1280, 600);
  try {
    const document = longLunch();
    document.offers["mi-soup"]!.image = "media:soup";
    const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, document)) }));
    await pick(el, "Soup");
    const body = modal(el).shadowRoot!.querySelector<HTMLElement>(".body")!;
    const search = el.shadowRoot!.querySelector<HTMLElement>('wt-input[name="menu-patch-search"]')!;
    const tree = el.shadowRoot!.querySelector<HTMLElement>('[data-test="tree"]')!;
    const editor = form(el);
    await vi.waitFor(() => expect(editor.scrollHeight).toBeGreaterThan(editor.clientHeight));
    const searchTop = search.getBoundingClientRect().top;
    const treeTop = tree.getBoundingClientRect().top;
    const photo = editor.querySelector("dashboard-image-upload")!;
    await photo.updateComplete;
    const preview = photo.shadowRoot!.querySelector<HTMLImageElement>("img")!;
    preview.src =
      'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"/>';
    await preview.decode();
    editor.scrollTop = editor.scrollHeight;
    expect(preview.clientHeight).toBeGreaterThan(0);
    expect(photo.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      editor.getBoundingClientRect().bottom,
    );
    expect(search.getBoundingClientRect().top).toBe(searchTop);
    expect(tree.getBoundingClientRect().top).toBe(treeTop);
    expect(body.scrollTop).toBe(0);
    expect(body.scrollHeight).toBeLessThanOrEqual(body.clientHeight);
    tree.scrollTop = 200;
    await pick(el, "Salad");
    expect(form(el).scrollTop).toBe(0);
    expect(tree.scrollTop).toBe(200);
    await page.viewport(390, 844);
    await vi.waitFor(() =>
      expect(form(el).getBoundingClientRect().top).toBeGreaterThan(
        tree.getBoundingClientRect().top,
      ),
    );
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    await pick(el, "Soup");
    await vi.waitFor(() =>
      expect(form(el).querySelector("h3")!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        body.getBoundingClientRect().bottom,
      ),
    );
  } finally {
    await page.viewport(before.width, before.height);
  }
});

it("leaves room in the scrolling tree for a row's focus ring", async () => {
  const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, longLunch())) }));
  const tree = el.shadowRoot!.querySelector<HTMLElement>('[data-test="tree"]')!;
  const drinks = node(el, "Drinks");
  drinks.scrollIntoView({ block: "nearest" });
  drinks.focus();
  const ring = parseFloat(getComputedStyle(drinks).outlineWidth);
  const reach = ring + parseFloat(getComputedStyle(drinks).outlineOffset);
  expect(ring).toBeGreaterThan(0);
  const box = tree.getBoundingClientRect();
  const row = drinks.getBoundingClientRect();
  expect(row.top - reach).toBeGreaterThanOrEqual(box.top);
  expect(row.bottom + reach).toBeLessThanOrEqual(box.top + tree.clientHeight);
  expect(row.left - reach).toBeGreaterThanOrEqual(box.left);
  expect(row.right + reach).toBeLessThanOrEqual(box.left + tree.clientWidth);
});

it("asks for an item to be picked before showing any form", async () => {
  const el = await mount();
  expect(form(el)).toBeNull();
  expect(el.shadowRoot!.querySelector('[data-test="pick-prompt"]')!.textContent!.trim()).toBe(
    "Pick an item to patch.",
  );
});

it("shows a dish's patchable fields and nothing else, in every content language", async () => {
  const el = await mount();
  await pick(el, "Soup");
  expect(form(el).querySelector("h3")!.textContent!.trim()).toBe("Soup");
  expect(fieldNames(el)).toEqual([
    "name",
    "customer-name-en",
    "kitchen-name",
    "description-en",
    "dashboard-image-upload",
    "price",
  ]);
  expect(field(el, "wt-input", "name").value).toBe("Soup");
  expect(field(el, "wt-input", "name").required).toBe(true);
  expect(form(el).querySelector(".customer-name")?.textContent).toContain("Soup for diners");
  expect(field(el, "wt-input", "kitchen-name").value).toBe("SOUP KITCHEN");
  expect(field(el, "wt-price-input", "price").value).toBe("3.00");
  expect(form(el).querySelector("wt-combobox")).toBeNull();
  expect(node(el, "Soup").getAttribute("aria-current")).toBe("true");
  expect(node(el, "Salad").hasAttribute("aria-current")).toBe(false);
  expect(form(el).querySelector('[data-test="variants-note"]')).toBeNull();
});

it("shows a section's internal name, customer names and picture", async () => {
  const el = await mount();
  await pick(el, "Drinks");
  expect(fieldNames(el)).toEqual(["internal-name", "names-en", "dashboard-image-upload"]);
  expect(field(el, "wt-input", "internal-name").required).toBe(true);
  expect(field(el, "wt-input", "names-en").inherited?.value).toBe("Drinks");
  expect(form(el).querySelector(".names")?.textContent).toContain("Drinks for diners");
});

it("marks an item changed when its price is edited, and unmarks it when set back", async () => {
  const el = await mount();
  await pick(el, "Soup");
  expect(changedDot(el, "Soup")).toBeNull();
  await type(el, "wt-price-input", "price", "3.5");
  expect(changedDot(el, "Soup")).not.toBeNull();
  expect(changedDot(el, "Soup")!.localName).toBe("dashboard-status-dot");
  expect(changedDot(el, "Soup")!.getAttribute("tone")).toBe("primary");
  expect(getComputedStyle(changedDot(el, "Soup")!).backgroundColor).toBe(
    computedColour(el.shadowRoot!, "var(--wt-color-primary)"),
  );
  expect(node(el, "Soup").textContent).toContain(t("menu_patch.changed"));
  expect(changedDot(el, "Salad")).toBeNull();
  expect(el.changes).toEqual([{ target: soup, field: "price", value: "3.50" }]);
  await type(el, "wt-price-input", "price", "3");
  expect(changedDot(el, "Soup")).toBeNull();
  expect(el.changes).toEqual([]);
});

it("reads a price as the Spanish dashboard writes it", async () => {
  setLocale("es");
  const el = await mount();
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "5,5");
  expect(el.changes).toEqual([{ target: soup, field: "price", value: "5.50" }]);
});

it("shows the inherited customer name and stages it when explicitly entered", async () => {
  const el = await mount();
  await pick(el, "Soup");
  const customer = field(el, "wt-input", "customer-name-en");
  await customer.updateComplete;
  const root = customer.shadowRoot!;
  expect(root.querySelector("input")).toHaveValue("");
  expect(root.querySelector("input")!.placeholder).toBe("Soup");
  expect(root.querySelector('wt-icon[name="inherit"]')?.checkVisibility()).toBe(true);
  expect(el.changes).toEqual([]);
  await type(el, "wt-input", "customer-name-en", "Soup");
  expect(root.querySelector('wt-icon[name="inherit"]')?.checkVisibility() ?? false).toBe(false);
  expect(el.changes).toEqual([
    {
      target: soup,
      field: "customerName",
      value: { en: "Soup" },
    },
  ]);
});

it("stages a translated name only for the edited language", async () => {
  const el = await mount();
  await pick(el, "Soup");
  await type(el, "wt-input", "customer-name-en", "Daily soup");
  expect(form(el).textContent).not.toContain(t("translations.not_saved"));
  expect(el.changes).toEqual([
    {
      target: soup,
      field: "customerName",
      value: { en: "Daily soup" },
    },
  ]);
});

it("stages a live name and description together on Done", async () => {
  const getContentSuggestions = vi.fn(async () => ({ service: "on" }));
  const el = await mount(stubApi({ getContentSuggestions }));
  await pick(el, "Soup");
  await editSecondName(el, "Daily soup", "With bread");
  expect(getContentSuggestions).not.toHaveBeenCalled();
  expect(el.changes).toEqual([
    { target: soup, field: "customerName", value: { es: "Daily soup" } },
    { target: soup, field: "description", value: { es: "With bread" } },
  ]);
  expect(form(el).querySelector(".description")?.textContent).toContain("With bread");
  expect(form(el).querySelector('[role="status"]')?.textContent).toContain(
    t("translations.not_saved"),
  );
});

it("stages a kitchen name and a picture", async () => {
  const el = await mount();
  await pick(el, "Soup");
  await type(el, "wt-input", "kitchen-name", "SOUP");
  form(el)
    .querySelector("dashboard-image-upload")!
    .dispatchEvent(
      new CustomEvent("image-changed", {
        detail: { image: "media:soup" },
        bubbles: true,
        composed: true,
      }),
    );
  await el.updateComplete;
  expect(el.changes).toEqual([
    { target: soup, field: "kitchenName", value: "SOUP" },
    { target: soup, field: "image", value: "media:soup" },
  ]);
  expect(form(el).querySelector("dashboard-image-upload")!.image).toBe("media:soup");
});

it.each([
  ["a dish", "Soup"],
  ["a variant", "Large"],
  ["an extras item", "Bread"],
] as const)(
  "offers no VAT for %s, served here or taken away, whatever the live menu holds",
  async (_kind, label) => {
    const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, lunch())) }));
    await pick(el, label);
    expect(form(el).querySelectorAll("wt-combobox")).toHaveLength(0);
    expect(fieldNames(el)).not.toContain("tax");
    expect(fieldNames(el)).not.toContain("takeaway-tax");
    expect(form(el).textContent).not.toContain("VAT");
  },
);

it("hands the picture chooser the venue's image library and no more", async () => {
  const api = stubApi();
  const el = await mount(api);
  await pick(el, "Soup");
  const upload = form(el).querySelector("dashboard-image-upload")!;
  expect(upload.api).toEqual({ imageLibraryRequest: api.imageLibraryRequest });
});

it("shows a blank staff name's error under the field and stages nothing", async () => {
  const el = await mount();
  await pick(el, "Soup");
  await type(el, "wt-input", "name", "Broth");
  expect(el.changes).toHaveLength(1);
  await type(el, "wt-input", "name", "  ");
  await press(el, "review");
  expect(field(el, "wt-input", "name").error).toBe(EMPTY_REQUIRED);
  expect(field(el, "wt-input", "name").value).toBe("  ");
  expect(el.changes).toEqual([]);
  expect(changedDot(el, "Soup")).toBeNull();
  await type(el, "wt-input", "name", "Broth");
  expect(field(el, "wt-input", "name").error).toBe("");
});

it("shows a blank section name's error under the field", async () => {
  const el = await mount();
  await pick(el, "Drinks");
  await type(el, "wt-input", "internal-name", "");
  await press(el, "review");
  expect(field(el, "wt-input", "internal-name").error).toBe(EMPTY_REQUIRED);
  expect(el.changes).toEqual([]);
});

it("shows a price the patch refuses under the field", async () => {
  const el = await mount();
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "");
  await press(el, "review");
  expect(field(el, "wt-price-input", "price").error).toBe(EMPTY_REQUIRED);
  await type(el, "wt-price-input", "price", "3.555");
  await press(el, "review");
  expect(field(el, "wt-price-input", "price").error).toBe(
    "Enter a nonnegative price with at most two decimal places.",
  );
  expect(el.changes).toEqual([]);
});

it("shows a translated name the patch refuses under the language that breaks it", async () => {
  const el = await mount();
  await pick(el, "Soup");
  await editSecondName(el, "x".repeat(4097));
  await press(el, "review");
  expect(form(el).querySelector(".customer-name .error")?.textContent).toBe(
    codeMessage("content.translation_invalid"),
  );
  expect(field(el, "wt-input", "customer-name-en").error).toBe("");
  expect(el.changes).toEqual([]);
});

it("stays open when a dialog inside it closes", async () => {
  const el = await mount();
  await pick(el, "Soup");
  form(el)
    .querySelector("dashboard-image-upload")!
    .dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
  await el.updateComplete;
  expect(el.open).toBe(true);
  expect(modal(el).open).toBe(true);
});

it("lists a dish's variants as links that pick them, and says it sells through them", async () => {
  const el = await mount();
  await pick(el, "Lemonade");
  expect(form(el).querySelector('[data-test="variants-note"]')!.textContent!.trim()).toBe(
    "Sold through its variants: the till charges each variant's own price.",
  );
  const links = [...form(el).querySelectorAll<HTMLElement>('[data-test="variant-link"]')];
  expect(links.map((link) => link.textContent!.trim())).toEqual(["Small", "Large"]);
  links[1]!.click();
  await el.updateComplete;
  expect(form(el).querySelector("h3")!.textContent!.trim()).toBe("Large");
  expect(node(el, "Large").getAttribute("aria-current")).toBe("true");
  expect(fieldNames(el)).toEqual([
    "name",
    "customer-name-en",
    "kitchen-name",
    "dashboard-image-upload",
    "price",
  ]);
  expect(form(el).querySelector('[data-test="variants-note"]')).toBeNull();
});

it("each tree item and variant links to its own address; Ctrl-click leaves it to the browser; a plain click shows its form", async () => {
  const el = await mount();
  const address = (key: string) => `/menus/patch/menu-lunch/item/${encodeURIComponent(key)}`;
  const heading = () =>
    el.shadowRoot!.querySelector('[data-test="form"] h3')?.textContent!.trim() ?? null;
  const variantLink = (name: string) =>
    [...form(el).querySelectorAll<HTMLElement>('[data-test="variant-link"]')].find(
      (link) => link.textContent!.trim() === name,
    )!;
  const watch = vi.fn((event: Event) => {
    const left = !event.defaultPrevented;
    event.preventDefault();
    return left;
  });
  window.addEventListener("click", watch);
  onTestFinished(() => window.removeEventListener("click", watch));
  const click = async (link: HTMLElement, ctrlKey: boolean) => {
    watch.mockClear();
    link.dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, ctrlKey }),
    );
    await el.updateComplete;
    return watch.mock.results[0]!.value as boolean;
  };
  const press = async (link: HTMLElement, key: string) => {
    link.focus();
    await userEvent.keyboard(key);
    await el.updateComplete;
  };

  expect(node(el, "Drinks").getAttribute("href")).toBe(address("section:sec-drinks"));
  expect(node(el, "Large").getAttribute("href")).toBe(address("variant:mi-lemonade:v-large"));
  const lemonade = node(el, "Lemonade");
  expect(lemonade.getAttribute("href")).toBe(address("offer:mi-lemonade"));
  expect(await click(lemonade, true)).toBe(true);
  expect(heading()).toBeNull();
  expect(await click(lemonade, false)).toBe(false);
  expect(heading()).toBe("Lemonade");

  expect(variantLink("Small").getAttribute("href")).toBe(address("variant:mi-lemonade:v-small"));
  expect(await click(variantLink("Small"), true)).toBe(true);
  expect(heading()).toBe("Lemonade");
  expect(await click(variantLink("Small"), false)).toBe(false);
  expect(heading()).toBe("Small");

  await press(node(el, "Lemonade"), " ");
  expect(heading()).toBe("Lemonade");
  await press(variantLink("Large"), " ");
  expect(heading()).toBe("Large");
  await press(node(el, "Lemonade"), "{Enter}");
  expect(heading()).toBe("Lemonade");
  await press(variantLink("Small"), "{Enter}");
  expect(heading()).toBe("Small");
});

describe("the item in the address", () => {
  const address = "/menus/patch/menu-lunch";
  const at = (key: string) => `${address}/item/${encodeURIComponent(key)}`;
  const heading = (el: MenuPatchDialog) =>
    el.shadowRoot!.querySelector('[data-test="form"] h3')?.textContent!.trim() ?? null;
  const bottom = (el: MenuPatchDialog) => el.shadowRoot!.querySelector("wt-form-actions")!.error;
  const visit = (path: string) => {
    const before = location.href;
    onTestFinished(() => history.replaceState(null, "", before));
    history.replaceState(null, "", path);
  };

  it("an item address shows that item's form when the live menu loads", async () => {
    visit(at("variant:mi-lemonade:v-large"));
    const read = deferred<LiveMenu>();
    const el = await mount(stubApi({ getLiveMenu: vi.fn(() => read.promise) }));
    expect(location.pathname).toBe(at("variant:mi-lemonade:v-large"));
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    onTestFinished(() => scrolled.mockRestore());
    read.resolve(live());
    await vi.waitFor(() => expect(heading(el)).toBe("Large"));
    expect(node(el, "Large").getAttribute("aria-current")).toBe("true");
    expect(scrolled.mock.contexts).toEqual([form(el)]);
    expect(location.pathname).toBe(at("variant:mi-lemonade:v-large"));
    expect(bottom(el)).toBe("");
  });

  it("picking another item changes the address, adds no history entry and asks nothing", async () => {
    visit(`${address}?help=1`);
    const request = vi.fn<NavigationLeave["request"]>(async () => "proceeded");
    const el = await mount();
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    await pick(el, "Soup");
    expect(location.pathname + location.search).toBe(`${at("offer:mi-soup")}?help=1`);
    const guard = new NavigationGuard(window, { isDirty: () => true, request });
    onTestFinished(() => guard.dispose());
    await pick(el, "Drinks");
    expect(location.pathname).toBe(at("section:sec-drinks"));
    expect(new URL(guard.href).pathname).toBe(at("section:sec-drinks"));
    expect(push).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  /** The long menu on a wide screen, once the tree is its own scrolling box. */
  const mountWide = async () => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(1280, 600);
    onTestFinished(() => page.viewport(before.width, before.height));
    const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, longLunch())) }));
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector(".layout.wide")).not.toBeNull());
    const tree = el.shadowRoot!.querySelector<HTMLElement>('[data-test="tree"]')!;
    expect(tree.scrollHeight).toBeGreaterThan(tree.clientHeight);
    return { el, tree };
  };

  it("an item address low in a long menu brings its row into view in the wide list", async () => {
    const behind = document.createElement("div");
    behind.style.height = "5000px";
    document.body.append(behind);
    onTestFinished(() => behind.remove());
    visit(at("offer:mi-35"));
    const { el, tree } = await mountWide();
    expect(heading(el)).toBe("Dish 35");
    await vi.waitFor(() => {
      const shown = tree.getBoundingClientRect();
      const row = node(el, "Dish 35").getBoundingClientRect();
      expect(row.bottom).toBeLessThanOrEqual(shown.bottom);
      expect(row.top).toBeGreaterThanOrEqual(shown.top);
    });
    // Just far enough: the row is the last one shown.
    expect(node(el, "Dish 36").getBoundingClientRect().bottom).toBeGreaterThan(
      tree.getBoundingClientRect().bottom,
    );
    expect(window.scrollY).toBe(0);
  });

  it("pressing an item leaves the wide list where it is, also when its row is partly hidden", async () => {
    visit(address);
    const { el, tree } = await mountWide();
    const partly = node(el, "Dish 20");
    tree.scrollTop +=
      partly.getBoundingClientRect().top +
      partly.offsetHeight / 2 -
      tree.getBoundingClientRect().bottom;
    const shown = tree.getBoundingClientRect();
    expect(partly.getBoundingClientRect().top).toBeLessThan(shown.bottom);
    expect(partly.getBoundingClientRect().bottom).toBeGreaterThan(shown.bottom);
    const scrollTop = tree.scrollTop;
    for (const label of ["Dish 20", "Dish 18"]) {
      await pick(el, label);
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
      expect(heading(el)).toBe(label);
      expect(tree.scrollTop).toBe(scrollTop);
    }
  });

  it("an item that has gone shows one line and clears its word", async () => {
    visit(at("offer:gone"));
    const el = await mount();
    expect(bottom(el)).toBe("This item is no longer in the live menu.");
    expect(heading(el)).toBeNull();
    expect(location.pathname).toBe(address);
    await pick(el, "Soup");
    expect(bottom(el)).toBe("");
  });

  it("leaves an address that is not this window's alone", async () => {
    visit("/menus/patch/menu-dinner/item/offer%3Ami-soup");
    const el = await mount();
    expect(heading(el)).toBeNull();
    await pick(el, "Soup");
    expect(location.pathname).toBe("/menus/patch/menu-dinner/item/offer%3Ami-soup");
  });
});

it("offers no price on a dish sold through its variants", async () => {
  const el = await mount();
  await pick(el, "Lemonade");
  expect(fieldNames(el)).toEqual([
    "name",
    "customer-name-en",
    "kitchen-name",
    "description-en",
    "dashboard-image-upload",
  ]);
});

/** Each variant row of the dish's form: its link's text and the values shown beside it. */
const variantRows = (el: MenuPatchDialog) =>
  [...form(el).querySelectorAll('[data-test="variant"]')].map((row) => ({
    link: row.querySelector('[data-test="variant-link"]')!.textContent!.trim(),
    values: row.querySelector('[data-test="variant-values"]')!.textContent!.trim(),
  }));

it("lists each variant with its price beside its link, as a patch would put it live", async () => {
  const document = lunch();
  const large = document.offers["mi-lemonade"]!.variants[1]!;
  large.unitPrice = "2.50";
  const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, document)) }));
  await pick(el, "Lemonade");
  expect(variantRows(el)).toEqual([
    { link: "Small", values: "€2.00" },
    { link: "Large", values: "€2.50" },
  ]);
  await pick(el, "Small");
  await type(el, "wt-price-input", "price", "1.80");
  await pick(el, "Lemonade");
  expect(variantRows(el)[0]).toEqual({ link: "Small", values: "€1.80" });
  setLocale("es");
  await el.updateComplete;
  expect(variantRows(el)[1]).toEqual({ link: "Large", values: "2,50 €" });
});

it(`fits a dish's variants and their values in the form at 390 px`, async () => {
  const before = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(390, 844);
  try {
    const document = lunch();
    document.offers["mi-lemonade"]!.variants[1]!.name =
      "Large jug of fresh lemonade for the whole table";
    const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, document)) }));
    await pick(el, "Lemonade");
    const formBox = form(el).getBoundingClientRect();
    expect(form(el).querySelectorAll('[data-test="variant"]')).toHaveLength(2);
    for (const row of form(el).querySelectorAll('[data-test="variant"]')) {
      const box = row.getBoundingClientRect();
      expect(box.right).toBeLessThanOrEqual(formBox.right + 0.5);
      expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
    }
    const textBox = (el: Element) => {
      const range = window.document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect();
    };
    const rows = form(el).querySelectorAll('[data-test="variant"]');
    const link = rows[1]!.querySelector("a[href]")!;
    const values = textBox(rows[1]!.querySelector(".variant-values")!);
    expect(values.top).toBeGreaterThanOrEqual(link.getBoundingClientRect().bottom - 0.5);
    expect(values.left).toBeCloseTo(link.getBoundingClientRect().left + 8, 0);
    const shortLink = rows[0]!.querySelector("a[href]")!.getBoundingClientRect();
    const shortValues = textBox(rows[0]!.querySelector(".variant-values")!);
    expect(shortValues.left - shortLink.right).toBeCloseTo(8, 0);
  } finally {
    await page.viewport(before.width, before.height);
  }
});

it("shows only a list's three name fields", async () => {
  const el = await mount();
  await pick(el, "Toppings");
  expect(form(el).querySelector(".customer-name .translation-missing")?.textContent).toBe(
    "Missing",
  );
  expect(fieldNames(el)).toEqual(["name", "customer-name-en", "kitchen-name"]);
  await type(el, "wt-input", "name", "Add-ons");
  expect(el.changes).toEqual([
    {
      target: { kind: "list", listKind: "extras", listId: "l-toppings" },
      field: "name",
      value: "Add-ons",
    },
  ]);
});

it("offers a photo even when the included folder sets it to blank", async () => {
  const document = lunch();
  const drinks = document.root.members[1] as Extract<
    MenuDocument["root"]["members"][number],
    { kind: "section" }
  >;
  drinks.fixed = { image: null };
  const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, document)) }));
  await pick(el, "Drinks");
  expect(fieldNames(el)).toEqual(["internal-name", "names-en", "dashboard-image-upload"]);
});

/** Lunch whose Starters is shown only through a folder that fixes its English name. */
function startersFixedInEnglish(): MenuDocument {
  const document = lunch();
  const starters = document.root.members[0] as Extract<
    MenuDocument["root"]["members"][number],
    { kind: "section" }
  >;
  starters.names = { en: "Fixed English", es: "First plates" };
  starters.fixed = { names: { en: "Fixed English" } };
  return document;
}

it("edits a folder name and reviews only the language changed", async () => {
  const document = startersFixedInEnglish();
  const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, document)) }));
  await pick(el, "Starters");
  const shown = (name: string) => {
    const input = field(el, "wt-input", name);
    return { value: input.value, disabled: input.disabled, hint: input.hint };
  };
  expect(shown("names-en")).toEqual({ value: "Fixed English", disabled: false, hint: "" });
  expect(form(el).querySelector(".names")?.textContent).toContain("First plates");
  await editSecondName(el, "Appetisers");
  await editSecondName(el, "First plates");
  await type(el, "wt-input", "names-en", "To start");
  await press(el, "review");
  expect(reviewLines(el)).toEqual([
    "Starters: Customer-facing name · English: Fixed English → To start",
  ]);
});

it("keeps the opening menu and its staged changes, when moved on the page", async () => {
  const data = new LiveData();
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3))
    .mockResolvedValueOnce(live(3))
    .mockResolvedValue(live(4));
  const el = await mount(stubApi({ liveData: data, getLiveMenu }));
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  const parent = el.parentElement!;
  el.remove();
  parent.append(el);
  await flush(el);
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await flush(el);
  expect(getLiveMenu).toHaveBeenCalledTimes(1);
  expect(modal(el).heading).toBe("Patch version 3 of Lunch Menu");
  expect(bottomMessage(el)).toBe("");
  expect(el.changes).toEqual([{ target: soup, field: "price", value: "4.00" }]);
});

it("says so when the menu has never been published", async () => {
  const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => null) }));
  expect(el.shadowRoot!.querySelector('.empty-read-message[role="status"]')!.textContent).toContain(
    codeMessage("menu_patch.not_published"),
  );
  expect(el.shadowRoot!.querySelector('[data-test="tree"]')).toBeNull();
});

it("explains a failed read and reads again on Try again", async () => {
  const getLiveMenu = vi
    .fn()
    .mockRejectedValueOnce(new Error("the box is unreachable"))
    .mockResolvedValueOnce(live());
  const el = await mount(stubApi({ getLiveMenu }));
  const error = el.shadowRoot!.querySelector('[data-test="read-error"]')!;
  expect(error.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
    "This menu could not be loaded.",
  );
  error.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await vi.waitFor(() => expect(treeLabels(el)).toContain("Soup"));
  expect(el.shadowRoot!.querySelector('[data-test="read-error"]')).toBeNull();
  expect(getLiveMenu).toHaveBeenCalledTimes(2);
});

it("reads nothing while closed, and starts afresh each time it opens", async () => {
  const api = stubApi();
  let finish!: (value: LiveMenu) => void;
  api.getLiveMenu.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { el } = await mountWidget<MenuPatchDialog>("dashboard-menu-patch-dialog", {
    api,
    menuId: "menu-lunch",
    menuName: "Lunch Menu",
  });
  await flush(el);
  expect(api.getLiveMenu).not.toHaveBeenCalled();
  expect(el.changes).toEqual([]);
  el.open = true;
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-placeholder")?.checkVisibility()).toBe(true),
  );
  finish(live());
  await flush(el);
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  modal(el).dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
  await el.updateComplete;
  expect(el.open).toBe(false);
  el.open = true;
  await flush(el);
  expect(api.getLiveMenu).toHaveBeenCalledTimes(2);
  expect(el.changes).toEqual([]);
  expect(form(el)).toBeNull();
});

it("reads the menu it is given when that changes while open", async () => {
  const api = stubApi();
  const el = await mount(api);
  el.menuId = "menu-dinner";
  await flush(el);
  expect(api.getLiveMenu).toHaveBeenLastCalledWith("menu-dinner");
});

const footerButton = (el: MenuPatchDialog, name: string) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    `wt-button[data-test="${name}"]`,
  );

const bottomMessage = (el: MenuPatchDialog) =>
  el.shadowRoot!.querySelector("wt-form-actions")!.error as string;

const reviewLines = (el: MenuPatchDialog) =>
  [...el.shadowRoot!.querySelectorAll('[data-test="review-line"]')].map((line) =>
    line.textContent!.trim(),
  );

const reviewNotes = (el: MenuPatchDialog) =>
  [...el.shadowRoot!.querySelectorAll('[data-test="review-note"]')].map((note) =>
    note.textContent!.trim(),
  );

async function press(el: MenuPatchDialog, name: string): Promise<void> {
  footerButton(el, name)!.click();
  await flush(el);
}

function refusal(code: string, params: Record<string, unknown>): Error {
  return Object.assign(new Error(code), { code, params });
}

it("keeps Review quiet and disabled until something is changed, and counts the changes", async () => {
  const el = await mount();
  const review = () => footerButton(el, "review")!;
  expect(review().disabled).toBe(true);
  expect(review().variant).toBe("secondary");
  expect(review().textContent!.trim()).toBe("Review 0 changes");
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  expect(review().disabled).toBe(false);
  expect(review().variant).toBe("primary");
  expect(review().textContent!.trim()).toBe("Review 1 change");
  await type(el, "wt-input", "name", "Broth");
  expect(review().textContent!.trim()).toBe("Review 2 changes");
  expect(bottomMessage(el)).toBe("");
});

it("keeps Review disabled after its first press while any field shows an error, even beside a staged change", async () => {
  const el = await mount();
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await pick(el, "Salad");
  await type(el, "wt-input", "name", "");
  expect(el.changes).toHaveLength(1);
  await press(el, "review");
  expect(el.shadowRoot!.querySelector('[data-test="review-step"]')).toBeNull();
  expect(footerButton(el, "review")!.disabled).toBe(true);
  expect(footerButton(el, "review")!.variant).toBe("primary");
  expect(bottomMessage(el)).toBe("Invalid fields in Salad.");
  footerButton(el, "review")!.click();
  await flush(el);
  expect(el.shadowRoot!.querySelector('[data-test="review-step"]')).toBeNull();
  await type(el, "wt-input", "name", "Green salad");
  expect(footerButton(el, "review")!.disabled).toBe(false);
  expect(bottomMessage(el)).toBe("");
  await type(el, "wt-input", "name", " ");
  expect(field(el, "wt-input", "name").error).toBe(EMPTY_REQUIRED);
  expect(footerButton(el, "review")!.disabled).toBe(true);
});

it("says nothing about a value's error until Review is pressed, then marks it and stays on editing", async () => {
  const el = await mount();
  await pick(el, "Salad");
  await type(el, "wt-input", "name", "");
  expect(field(el, "wt-input", "name").error).toBe("");
  expect(node(el, "Salad").querySelector('[data-test="needs-correcting"]')).toBeNull();
  expect(bottomMessage(el)).toBe("");
  expect(el.changes).toEqual([]);
  expect(footerButton(el, "review")!.disabled).toBe(false);
  expect(footerButton(el, "review")!.variant).toBe("primary");
  expect(footerButton(el, "review")!.textContent!.trim()).toBe("Review 1 change");
  await press(el, "review");
  expect(el.shadowRoot!.querySelector('[data-test="review-step"]')).toBeNull();
  expect(field(el, "wt-input", "name").error).toBe(EMPTY_REQUIRED);
  expect(field(el, "wt-input", "name").value).toBe("");
  expect(el.shadowRoot!.activeElement).toBe(field(el, "wt-input", "name"));
  expect(node(el, "Salad").querySelector('[data-test="needs-correcting"]')).not.toBeNull();
  expect(bottomMessage(el)).toBe("Invalid fields in Salad.");
});

it("on Review, opens the first item holding an error and focuses its field", async () => {
  const el = await mount();
  await pick(el, "Salad");
  await type(el, "wt-input", "name", "");
  await pick(el, "Drinks");
  await type(el, "wt-input", "internal-name", "");
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  expect(form(el).querySelector("h3")!.textContent!.trim()).toBe("Salad");
  expect(el.shadowRoot!.activeElement).toBe(field(el, "wt-input", "name"));
  expect(node(el, "Drinks").querySelector('[data-test="needs-correcting"]')).not.toBeNull();
  expect(bottomMessage(el)).toBe("Invalid fields in Salad and Drinks.");
});

it("on Review, stays on the item shown when it holds an error and focuses its field", async () => {
  const el = await mount();
  await pick(el, "Salad");
  await type(el, "wt-input", "name", "");
  await pick(el, "Drinks");
  await type(el, "wt-input", "internal-name", "");
  await press(el, "review");
  expect(form(el).querySelector("h3")!.textContent!.trim()).toBe("Drinks");
  expect(el.shadowRoot!.activeElement).toBe(field(el, "wt-input", "internal-name"));
});

it("says nothing about errors again until Review is pressed once the dialog reopens", async () => {
  const el = await mount();
  await pick(el, "Salad");
  await type(el, "wt-input", "name", "");
  await press(el, "review");
  expect(field(el, "wt-input", "name").error).toBe(EMPTY_REQUIRED);
  modal(el).dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
  await el.updateComplete;
  el.open = true;
  await flush(el);
  await pick(el, "Salad");
  await type(el, "wt-input", "name", "");
  expect(field(el, "wt-input", "name").error).toBe("");
  expect(bottomMessage(el)).toBe("");
  expect(footerButton(el, "review")!.disabled).toBe(false);
});

it.each([
  ["ca-ES", "Corregeix"],
  ["ca-ES-valencia", "Corregix"],
])("localises the live correction review in %s", async (locale, correct) => {
  setLocale(locale);
  const el = await mount();
  expect(modal(el).heading).toBe(`${correct} la versió 3 de Lunch Menu`);
  await pick(el, "Soup");
  await type(el, "wt-input", "name", "Tomato Soup");
  await press(el, "review");
  expect(footerButton(el, "put-live")?.textContent?.trim()).toBe("Publica ara");
});

it("reviews each change as old → new with the notes that always apply, then goes back", async () => {
  const el = await mount();
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "3.5");
  await press(el, "review");
  expect(reviewLines(el)).toEqual(["Soup: Price €3.00 → €3.50"]);
  expect(reviewNotes(el)).toEqual([
    "Lines already on open orders keep their old price.",
    "The next publish puts the old values back unless you also correct the menu or the products.",
  ]);
  expect(form(el)).toBeNull();
  expect(footerButton(el, "put-live")!.textContent!.trim()).toBe("Put live now");
  expect(footerButton(el, "put-live")!.variant).toBe("primary");
  await press(el, "keep-editing");
  expect(el.shadowRoot!.querySelector('[data-test="review-step"]')).toBeNull();
  expect(field(el, "wt-price-input", "price").value).toBe("3.5");
  expect(el.changes).toEqual([{ target: soup, field: "price", value: "3.50" }]);
});

it("says a queued version, named by its date, will not carry the changes", async () => {
  const el = await mount(
    stubApi({
      getMenuPublications: vi.fn(async () =>
        publications(
          { date: "2026-10-01", time: "08:00", state: "activated" },
          { date: "2026-10-20", time: "08:00", state: "cancelled" },
          { date: "2026-11-03", time: "08:00" },
        ),
      ),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  expect(reviewNotes(el)[1]).toBe(
    "The version going live on 3 Nov 2026, 08:00 does not include these changes.",
  );
});

it.each([
  [[1], "Lunch Menu: the other corrections are live. Not applied: Salad (Prep station name)."],
  [
    [0, 1],
    "Lunch Menu: no corrections applied. Not applied: Soup (Price) and Salad (Prep station name).",
  ],
] as const)(
  "names the omitted items from the opening menu for indexes %j",
  async (skipped, words) => {
    const el = await mount(
      stubApi({ patchLiveMenu: vi.fn().mockResolvedValue({ ...patched, skipped }) }),
    );
    let notice: (() => string) | undefined;
    el.addEventListener("wt-menu-patched", (event) => {
      notice = event.detail.notice;
    });
    await pick(el, "Soup");
    await type(el, "wt-price-input", "price", "4");
    await pick(el, "Salad");
    await type(el, "wt-input", "kitchen-name", "SALAD");
    await press(el, "review");
    await press(el, "put-live");
    expect(notice?.()).toBe(words);
    setLocale("es-ES");
    expect(notice?.()).not.toBe(words);
    expect(el.open).toBe(false);
  },
);

it("names the omitted price when the same dish's name went live", async () => {
  const el = await mount(
    stubApi({ patchLiveMenu: vi.fn().mockResolvedValue({ ...patched, skipped: [1] }) }),
  );
  let notice: (() => string) | undefined;
  el.addEventListener("wt-menu-patched", (event) => {
    notice = event.detail.notice;
  });
  await pick(el, "Soup");
  await type(el, "wt-input", "name", "Winter soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  await press(el, "put-live");
  expect(notice?.()).toBe("Lunch Menu: the other corrections are live. Not applied: Soup (Price).");
});

it("puts only the changes live, then says so and closes", async () => {
  const api = stubApi();
  const el = await mount(api);
  const patchedEvents: MenuPatchResult[] = [];
  el.addEventListener("wt-menu-patched", (event) => patchedEvents.push(event.detail));
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  await press(el, "put-live");
  expect(api.patchLiveMenu).toHaveBeenCalledWith("menu-lunch", {
    changes: [{ target: soup, field: "price", value: "4.00" }],
  });
  expect(patchedEvents).toEqual([patched]);
  expect(el.open).toBe(false);
  expect(modal(el).open).toBe(false);
});

it("puts a refused value back under its field, on its item, with the bottom message", async () => {
  const el = await mount(
    stubApi({
      patchLiveMenu: vi.fn(async () => {
        throw refusal("menu_patch.invalid", { change: 1, field: "kitchenName" });
      }),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await pick(el, "Salad");
  await type(el, "wt-input", "kitchen-name", "SALAD");
  await pick(el, "Soup");
  await press(el, "review");
  await press(el, "put-live");
  expect(el.shadowRoot!.querySelector('[data-test="review-step"]')).toBeNull();
  expect(form(el).querySelector("h3")!.textContent!.trim()).toBe("Salad");
  expect(field(el, "wt-input", "kitchen-name").error).toBe("Check this value.");
  expect(field(el, "wt-input", "kitchen-name").value).toBe("SALAD");
  expect(bottomMessage(el)).toBe("Invalid fields in Salad.");
  expect(el.shadowRoot!.activeElement).toBe(field(el, "wt-input", "kitchen-name"));
  expect(el.changes).toEqual([
    { target: soup, field: "price", value: "4.00" },
    { target: { kind: "offer", menuItemId: "mi-salad" }, field: "kitchenName", value: "SALAD" },
  ]);
  expect(footerButton(el, "review")!.disabled).toBe(false);
  await type(el, "wt-input", "kitchen-name", "GREEN SALAD");
  expect(field(el, "wt-input", "kitchen-name").error).toBe("");
  expect(bottomMessage(el)).toBe("");
});

it("keeps a refused field's sentence until the next send", async () => {
  const patchLiveMenu = vi
    .fn()
    .mockRejectedValueOnce(refusal("menu_patch.invalid", { change: 0, field: "kitchenName" }))
    .mockRejectedValueOnce(new Error("the box is unreachable"));
  const el = await mount(stubApi({ patchLiveMenu }));
  await pick(el, "Salad");
  await type(el, "wt-input", "kitchen-name", "SALAD");
  await press(el, "review");
  await press(el, "put-live");
  await pick(el, "Soup");
  await pick(el, "Salad");
  expect(field(el, "wt-input", "kitchen-name").error).toBe("Check this value.");
  expect(node(el, "Salad").querySelector('[data-test="needs-correcting"]')).not.toBeNull();
  await press(el, "review");
  expect(reviewLines(el)).toHaveLength(1);
  await press(el, "put-live");
  expect(patchLiveMenu).toHaveBeenCalledTimes(2);
  expect(bottomMessage(el)).toBe(codeMessage("server.internal"));
  await press(el, "keep-editing");
  expect(field(el, "wt-input", "kitchen-name").error).toBe("");
  expect(node(el, "Salad").querySelector('[data-test="needs-correcting"]')).toBeNull();
  expect(field(el, "wt-input", "kitchen-name").value).toBe("SALAD");
});

it.each(["content.translation_required", "content.translation_invalid"])(
  "shows %s: the refusal's own reason under the first language of a translated field",
  async (reason) => {
    const el = await mount(
      stubApi({
        patchLiveMenu: vi.fn(async () => {
          throw refusal("menu_patch.invalid", {
            change: 0,
            field: "customerName",
            reason,
          });
        }),
      }),
    );
    await pick(el, "Soup");
    await type(el, "wt-input", "customer-name-en", "Daily soup");
    await press(el, "review");
    await press(el, "put-live");
    expect(field(el, "wt-input", "customer-name-en").error).toBe(codeMessage(reason));
    expect(form(el).querySelector(".customer-name .error")).toBeNull();
  },
);

it("explains a refusal that names no field shown, at the bottom, and keeps Put live working", async () => {
  for (const [error, message] of [
    [refusal("menu.not_found", { menuId: "menu-lunch" }), codeMessage("menu.not_found")],
    [new Error("the box is unreachable"), codeMessage("server.internal")],
  ] as const) {
    const el = await mount(stubApi({ patchLiveMenu: vi.fn().mockRejectedValue(error) }));
    await pick(el, "Soup");
    await type(el, "wt-price-input", "price", "4");
    await press(el, "review");
    await press(el, "put-live");
    expect(bottomMessage(el)).toBe(message);
    expect(footerButton(el, "reload")).toBeNull();
    expect(reviewLines(el)).toEqual(["Soup: Price €3.00 → €4.00"]);
    expect(footerButton(el, "put-live")!.disabled).toBe(false);
    expect(el.open).toBe(true);
    cleanupWidgets();
  }
});

it("disables the dialog's actions while the patch is being put live", async () => {
  let finish!: (value: MenuPatchResult) => void;
  const el = await mount(
    stubApi({ patchLiveMenu: vi.fn(() => new Promise((resolve) => (finish = resolve))) }),
  );
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  await press(el, "put-live");
  expect(footerButton(el, "put-live")!.loading).toBe(true);
  expect(footerButton(el, "keep-editing")!.disabled).toBe(true);
  expect(modal(el).dismissible).toBe(false);
  finish(patched);
  await flush(el);
  expect(el.open).toBe(false);
});

it("ignores a patch's answer once the dialog has closed", async () => {
  let finish!: (value: MenuPatchResult) => void;
  const el = await mount(
    stubApi({ patchLiveMenu: vi.fn(() => new Promise((resolve) => (finish = resolve))) }),
  );
  const events: unknown[] = [];
  el.addEventListener("wt-menu-patched", (event) => events.push(event));
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  await press(el, "put-live");
  el.open = false;
  await flush(el);
  el.open = true;
  await flush(el);
  finish(patched);
  await flush(el);
  expect(events).toEqual([]);
  expect(el.open).toBe(true);
});

it("closes from its Close button", async () => {
  const el = await mount();
  await press(el, "close");
  await vi.waitFor(() => expect(el.open).toBe(false));
});

it("explains a failed read of the menu's scheduled versions", async () => {
  const el = await mount(
    stubApi({ getMenuPublications: vi.fn().mockRejectedValue(new Error("unreachable")) }),
  );
  expect(
    el.shadowRoot!.querySelector('[data-test="read-error"] [role="alert"]')?.textContent?.trim(),
  ).toBe("This menu could not be loaded.");
});

it("puts the live values back when its changes are discarded", async () => {
  const coordinator = createLeaveCoordinator(async () => "discard", window);
  const answer = (event: Event) =>
    (event as CustomEvent<{ accept(value: typeof coordinator): void }>).detail.accept(coordinator);
  document.body.addEventListener("wt-leave-coordinator", answer);
  try {
    const el = await mount();
    await pick(el, "Soup");
    await type(el, "wt-price-input", "price", "4");
    await press(el, "review");
    expect(coordinator.isDirty()).toBe(true);
    await coordinator.request({ scopes: "all", reason: "cancel", proceed() {} });
    await el.updateComplete;
    expect(el.changes).toEqual([]);
    expect(el.shadowRoot!.querySelector('[data-test="review-step"]')).toBeNull();
    expect(field(el, "wt-price-input", "price").value).toBe("3.00");
    expect(footerButton(el, "review")!.disabled).toBe(true);
  } finally {
    document.body.removeEventListener("wt-leave-coordinator", answer);
    coordinator.dispose();
  }
});

it("sends a patch once however often Put live is pressed", async () => {
  let finish!: (value: MenuPatchResult) => void;
  const api = stubApi({
    patchLiveMenu: vi.fn(() => new Promise((resolve) => (finish = resolve))),
  });
  const el = await mount(api);
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  await press(el, "put-live");
  footerButton(el, "put-live")!.dispatchEvent(new MouseEvent("click"));
  await flush(el);
  expect(api.patchLiveMenu).toHaveBeenCalledTimes(1);
  finish(patched);
  await flush(el);
});

it("ignores a refusal once the dialog has closed", async () => {
  let refuse!: (error: Error) => void;
  const el = await mount(
    stubApi({
      patchLiveMenu: vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  await press(el, "put-live");
  el.open = false;
  await flush(el);
  refuse(refusal("menu.not_found", { menuId: "menu-lunch" }));
  await flush(el);
  el.open = true;
  await flush(el);
  expect(footerButton(el, "review")).not.toBeNull();
  expect(bottomMessage(el)).toBe("");
});

it("is no longer an unsaved draft by the time it says the patch is live", async () => {
  const coordinator = createLeaveCoordinator(async () => "keep", window);
  const answer = (event: Event) =>
    (event as CustomEvent<{ accept(value: typeof coordinator): void }>).detail.accept(coordinator);
  document.body.addEventListener("wt-leave-coordinator", answer);
  try {
    const el = await mount();
    const dirtyWhenPatched: boolean[] = [];
    el.addEventListener("wt-menu-patched", () => dirtyWhenPatched.push(coordinator.isDirty()));
    await pick(el, "Soup");
    await type(el, "wt-price-input", "price", "4");
    await press(el, "review");
    await press(el, "put-live");
    expect(dirtyWhenPatched).toEqual([false]);
  } finally {
    document.body.removeEventListener("wt-leave-coordinator", answer);
    coordinator.dispose();
  }
});

it("marks the item holding a refused field, and names it, when another item is picked", async () => {
  const el = await mount();
  await pick(el, "Salad");
  await type(el, "wt-input", "name", "");
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  expect(footerButton(el, "review")!.disabled).toBe(true);
  await pick(el, "Soup");
  const mark = node(el, "Salad").querySelector('[data-test="needs-correcting"]');
  expect(mark!.textContent).toContain("Needs correcting");
  expect(node(el, "Soup").querySelector('[data-test="needs-correcting"]')).toBeNull();
  expect(bottomMessage(el)).toBe("Invalid fields in Salad.");
  setLocale("es");
  await el.updateComplete;
  expect(node(el, "Salad").querySelector('[data-test="needs-correcting"]')!.textContent).toContain(
    "Necesita corrección",
  );
});

it("says under the picture that a refused picture left the image library, as its chooser's description", async () => {
  const el = await mount(
    stubApi({
      patchLiveMenu: vi.fn(async () => {
        throw refusal("menu_patch.invalid", {
          change: 0,
          field: "image",
          reason: "image.not_found",
        });
      }),
    }),
  );
  await pick(el, "Soup");
  const pickPicture = (image: string) =>
    form(el)
      .querySelector("dashboard-image-upload")!
      .dispatchEvent(
        new CustomEvent("image-changed", { detail: { image }, bubbles: true, composed: true }),
      );
  pickPicture("media:deleted");
  await el.updateComplete;
  await press(el, "review");
  await press(el, "put-live");
  const upload = form(el).querySelector("dashboard-image-upload")!;
  await upload.updateComplete;
  const gone = "This image is no longer in the image library.";
  expect(upload.shadowRoot!.querySelector('[data-test="image-error"]')!.textContent!.trim()).toBe(
    gone,
  );
  const choose = upload.shadowRoot!.querySelector('wt-button[data-test="choose-image"]')!;
  await expect
    .element(page.elementLocator(choose.shadowRoot!.querySelector("button")!))
    .toHaveAccessibleDescription(gone);
  pickPicture("media:soup");
  await el.updateComplete;
  await upload.updateComplete;
  expect(upload.shadowRoot!.querySelector('[data-test="image-error"]')).toBeNull();
  await expect
    .element(page.elementLocator(choose.shadowRoot!.querySelector("button")!))
    .toHaveAccessibleDescription("");
});

it("moves focus to the variant's form when a dish's link to it is followed", async () => {
  const el = await mount();
  await pick(el, "Lemonade");
  const link = form(el).querySelectorAll<HTMLElement>('[data-test="variant-link"]')[1]!;
  await userEvent.click(link);
  await el.updateComplete;
  expect(form(el).querySelector("h3")!.textContent!.trim()).toBe("Large");
  expect(el.shadowRoot!.activeElement).toBe(form(el).querySelector("h3"));
});

for (const [width, height] of [
  [1280, 700],
  [390, 844],
] as const)
  it(`shows the focused variant heading without a ring after following its dish's link, at ${width}×${height}`, async () => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, height);
    try {
      const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, longLunch())) }));
      await pick(el, "Lemonade");
      const body = modal(el).shadowRoot!.querySelector<HTMLElement>(".body")!;
      const scroller = width > 400 ? form(el) : body;
      await vi.waitFor(() => expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight));
      scroller.scrollTop = scroller.scrollHeight;
      const heading = form(el).querySelector("h3")!;
      expect(heading.getBoundingClientRect().top).toBeLessThan(
        scroller.getBoundingClientRect().top,
      );
      const link = form(el).querySelectorAll<HTMLElement>('[data-test="variant-link"]')[1]!;
      link.focus();
      await userEvent.keyboard("{Enter}");
      await el.updateComplete;
      const focused = form(el).querySelector("h3")!;
      expect(focused.textContent!.trim()).toBe("Large");
      expect(el.shadowRoot!.activeElement).toBe(focused);
      expect(focused.matches(":focus-visible")).toBe(true);
      expect(getComputedStyle(focused).outlineStyle).toBe("none");
      expect(focused.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        scroller.getBoundingClientRect().top,
      );
    } finally {
      await page.viewport(before.width, before.height);
    }
  });

it("keeps focus on a tree item when it is picked", async () => {
  const el = await mount();
  await userEvent.click(node(el, "Lemonade"));
  await el.updateComplete;
  expect(el.shadowRoot!.activeElement).toBe(node(el, "Lemonade"));
});

it("saves both edits when English is switched off before the box receives them", async () => {
  setContentLanguages({ defaultLanguage: "es", languages: ["es", "en"] });
  const document = lunch();
  document.offers["mi-soup"]!.customerName = { es: "Soup", en: "Soup" };
  let saved: MenuDocument | undefined;
  const api = stubApi({
    getLiveMenu: vi.fn(async () => live(3, document)),
    patchLiveMenu: vi.fn(async (_menuId, { changes }) => {
      saved = applyMenuPatch(document, changes, {
        defaultLanguage: "es",
        languages: ["es"],
      }).document;
      return patched;
    }),
  });
  const el = await mount(api);
  await pick(el, "Soup");
  await type(el, "wt-input", "customer-name-es", "Daily soup");
  await editSecondName(el, "Fresh soup");
  setContentLanguages({ defaultLanguage: "es", languages: ["es"] });
  await flush(el);
  expect(form(el).querySelector(".customer-name")?.textContent).toContain("Fresh soup");
  await editSecondName(el, "Seasonal soup");
  await press(el, "review");
  expect(reviewLines(el)).toHaveLength(2);
  await press(el, "put-live");
  expect(el.open).toBe(false);
  expect(saved?.offers["mi-soup"]!.customerName).toEqual({ es: "Daily soup", en: "Seasonal soup" });
});

it("Patch cannot change declarations on any kind of item", async () => {
  const el = await mount();
  for (const label of ["Drinks", "Toppings", "Soup", "Lemonade", "Small", "Bread"]) {
    await pick(el, label);
    expect(form(el).querySelector('input[type="checkbox"]'), label).toBeNull();
  }
});
