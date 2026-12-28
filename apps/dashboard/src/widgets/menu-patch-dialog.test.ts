import { EMPTY_REQUIRED } from "@waitron/ui";
import { productDeclarationValues } from "@waitron/menu/src/declaration-values.js";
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
  MenuPatchTarget,
  MenuPublicationsAnswer,
  PatchDraftAnswer,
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

const MILK = productDeclarationValues({
  allergens: { milk: {} },
  dietOverride: null,
  dietaryDeclarations: [],
});

const CURRENT: PatchDraftAnswer["declarations"] = {
  "p-soup": MILK,
  "p-salad": MILK,
  "p-lemonade": MILK,
  "v-small": MILK,
  "v-large": MILK,
  "p-bread": MILK,
};

/** Its revision differs whenever its declarations or queued versions do, as the server's does. */
function live(
  number = 3,
  document = lunch(),
  queued: PatchDraftAnswer["queued"] = [],
  declarations = CURRENT,
): PatchDraftAnswer {
  return {
    versionId: `v-${number}`,
    number,
    since: "2026-10-27T09:00:00.000Z",
    document,
    revision: JSON.stringify([declarations, queued]),
    declarations,
    queued,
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

const patched: MenuPatchResult = { versionId: "v-5", number: 5, requeued: [] };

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
      'wt-input, wt-price-input, wt-combobox, dashboard-image-upload, input[type="checkbox"]',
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

const newerNotice = (number: number) =>
  `Version ${number} went live while you were patching. Changes that still fit can be kept.`;

/** Waits for the notice that version `number` went live while the draft held work, checks the
 * dialog still shows version 3, then presses Reload. */
async function reloadOnto(el: MenuPatchDialog, number: number): Promise<void> {
  await vi.waitFor(() => expect(bottomMessage(el)).toContain(newerNotice(number)));
  expect(modal(el).heading).toBe("Patch version 3 of Lunch Menu");
  await press(el, "reload");
}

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
    "customer-name-es",
    "kitchen-name",
    "description-en",
    "description-es",
    "dashboard-image-upload",
    "price",
    "declarations",
  ]);
  expect(field(el, "wt-input", "name").value).toBe("Soup");
  expect(field(el, "wt-input", "name").required).toBe(true);
  expect(field(el, "wt-input", "customer-name-es").value).toBe("Soup for diners");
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
  expect(fieldNames(el)).toEqual([
    "internal-name",
    "names-en",
    "names-es",
    "dashboard-image-upload",
  ]);
  expect(field(el, "wt-input", "internal-name").required).toBe(true);
  expect(field(el, "wt-input", "names-es").value).toBe("Drinks for diners");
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
      value: { en: "Soup", es: "Soup for diners" },
    },
  ]);
});

it("stages a translated name as every content language's text", async () => {
  const el = await mount();
  await pick(el, "Soup");
  await type(el, "wt-input", "customer-name-en", "Daily soup");
  expect(el.changes).toEqual([
    {
      target: soup,
      field: "customerName",
      value: { en: "Daily soup", es: "Soup for diners" },
    },
  ]);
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
  await type(el, "wt-input", "customer-name-es", "x".repeat(4097));
  await press(el, "review");
  expect(field(el, "wt-input", "customer-name-es").error).toBe(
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
    "customer-name-es",
    "kitchen-name",
    "dashboard-image-upload",
    "price",
    "declarations",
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
    const read = deferred<PatchDraftAnswer>();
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
    "customer-name-es",
    "kitchen-name",
    "description-en",
    "description-es",
    "dashboard-image-upload",
    "declarations",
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
  expect(fieldNames(el)).toEqual(["name", "customer-name-en", "customer-name-es", "kitchen-name"]);
  await type(el, "wt-input", "name", "Add-ons");
  expect(el.changes).toEqual([
    {
      target: { kind: "list", listKind: "extras", listId: "l-toppings" },
      field: "name",
      value: "Add-ons",
    },
  ]);
});

it("leaves out a field no copy of the section takes", async () => {
  const document = lunch();
  const drinks = document.root.members[1] as Extract<
    MenuDocument["root"]["members"][number],
    { kind: "section" }
  >;
  drinks.fixed = { image: null };
  const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, document)) }));
  await pick(el, "Drinks");
  expect(fieldNames(el)).toEqual(["internal-name", "names-en", "names-es"]);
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

it("draws a name language every copy's folder fixes as disabled, and reviews only what changes", async () => {
  const document = startersFixedInEnglish();
  const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, document)) }));
  await pick(el, "Starters");
  const shown = (name: string) => {
    const input = field(el, "wt-input", name);
    return { value: input.value, disabled: input.disabled, hint: input.hint };
  };
  expect([shown("names-en"), shown("names-es")]).toEqual([
    { value: "Fixed English", disabled: true, hint: "The included folder sets this name." },
    { value: "First plates", disabled: false, hint: "" },
  ]);
  await type(el, "wt-input", "names-es", "To start");
  await press(el, "review");
  expect(reviewLines(el)).toEqual([
    "Starters: Customer-facing name · Spanish: First plates → To start",
  ]);
});

it("lets go of a section name typed only in a language a newer version's folder fixes", async () => {
  const data = new LiveData();
  const before = lunch();
  (before.root.members[0] as { names: Record<string, string> }).names = {
    en: "Starters",
    es: "First plates",
  };
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3, before))
    .mockResolvedValue(live(4, startersFixedInEnglish()));
  const api = stubApi({ liveData: data, getLiveMenu });
  const el = await mount(api);
  await pick(el, "Starters");
  await type(el, "wt-input", "names-en", "Openers");
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  expect(el.changes).toEqual([]);
  expect(droppedNote(el)).toBe("1 change no longer fits the live version and was dropped.");
  expect(field(el, "wt-input", "names-en").value).toBe("Fixed English");
  expect(field(el, "wt-input", "names-en").disabled).toBe(true);
  expect(footerButton(el, "review")!.disabled).toBe(true);
  await type(el, "wt-input", "names-es", "To start");
  expect(el.changes).toEqual([
    {
      target: { kind: "section", sectionId: "sec-starters" },
      field: "names",
      value: { en: "Fixed English", es: "To start" },
    },
  ]);
});

it("shows a newer version's folder name in its locked language beside a staged change to another", async () => {
  const data = new LiveData();
  const before = lunch();
  (before.root.members[0] as { names: Record<string, string> }).names = {
    en: "Starters",
    es: "First plates",
  };
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3, before))
    .mockResolvedValue(live(4, startersFixedInEnglish()));
  const el = await mount(stubApi({ liveData: data, getLiveMenu }));
  await pick(el, "Starters");
  await type(el, "wt-input", "names-en", "Openers");
  await type(el, "wt-input", "names-es", "To start");
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  expect(field(el, "wt-input", "names-en").value).toBe("Fixed English");
  expect(field(el, "wt-input", "names-es").value).toBe("To start");
  expect(droppedNote(el)).toBeNull();
  expect(el.changes).toEqual([
    {
      target: { kind: "section", sectionId: "sec-starters" },
      field: "names",
      value: { en: "Fixed English", es: "To start" },
    },
  ]);
});

it("says so when a Reload replaces typed name text that a newer version's folder now sets, keeping the rest", async () => {
  const data = new LiveData();
  const before = lunch();
  (before.root.members[0] as { names: Record<string, string> }).names = {
    en: "Starters",
    es: "First plates",
  };
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3, before))
    .mockResolvedValue(live(4, startersFixedInEnglish()));
  const el = await mount(stubApi({ liveData: data, getLiveMenu }));
  await pick(el, "Starters");
  await type(el, "wt-input", "names-en", "Openers");
  await type(el, "wt-input", "names-es", "To start");
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  expect(field(el, "wt-input", "names-es").value).toBe("To start");
  expect(el.changes).toHaveLength(1);
  expect(folderNote(el)).toBe(
    "1 change lost the name typed in a language the included folder now sets.",
  );
  expect(droppedNote(el)).toBeNull();
  expect(trimmedNote(el)).toBeNull();
});

it("lets go of a name language failing its own check once a newer version's folder sets it, and stages the rest", async () => {
  const data = new LiveData();
  const before = lunch();
  (before.root.members[0] as { names: Record<string, string> }).names = {
    en: "Starters",
    es: "First plates",
  };
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3, before))
    .mockResolvedValue(live(4, startersFixedInEnglish()));
  const el = await mount(stubApi({ liveData: data, getLiveMenu }));
  await pick(el, "Starters");
  await type(el, "wt-input", "names-en", "x".repeat(5000));
  await type(el, "wt-input", "names-es", "To start");
  await press(el, "review");
  expect(field(el, "wt-input", "names-en").error).not.toBe("");
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  expect(field(el, "wt-input", "names-en").value).toBe("Fixed English");
  expect(field(el, "wt-input", "names-en").error).toBe("");
  expect(el.changes).toEqual([
    {
      target: { kind: "section", sectionId: "sec-starters" },
      field: "names",
      value: { en: "Fixed English", es: "To start" },
    },
  ]);
  expect(footerButton(el, "review")!.disabled).toBe(false);
  expect(bottomMessage(el)).toBe(
    "1 change lost the name typed in a language the included folder now sets.",
  );
});

it("says so when a Reload replaces typed name text that a newer version's folder now sets in a field failing its own check", async () => {
  const data = new LiveData();
  const before = lunch();
  (before.root.members[0] as { names: Record<string, string> }).names = {
    en: "Starters",
    es: "First plates",
  };
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3, before))
    .mockResolvedValue(live(4, startersFixedInEnglish()));
  const el = await mount(stubApi({ liveData: data, getLiveMenu }));
  await pick(el, "Starters");
  await type(el, "wt-input", "names-en", "Openers");
  await type(el, "wt-input", "names-es", "x".repeat(5000));
  await press(el, "review");
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  expect(field(el, "wt-input", "names-en").value).toBe("Fixed English");
  expect(field(el, "wt-input", "names-es").error).not.toBe("");
  expect(folderNote(el)).toBe(
    "1 change lost the name typed in a language the included folder now sets.",
  );
  await type(el, "wt-input", "names-es", "To start");
  expect(el.changes).toEqual([
    {
      target: { kind: "section", sectionId: "sec-starters" },
      field: "names",
      value: { en: "Fixed English", es: "To start" },
    },
  ]);
});

it("says in Spanish that a newer version's folder took typed name text", async () => {
  const data = new LiveData();
  const before = lunch();
  (before.root.members[0] as { names: Record<string, string> }).names = {
    en: "Starters",
    es: "First plates",
  };
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3, before))
    .mockResolvedValue(live(4, startersFixedInEnglish()));
  const el = await mount(stubApi({ liveData: data, getLiveMenu }));
  await pick(el, "Starters");
  await type(el, "wt-input", "names-en", "Openers");
  await type(el, "wt-input", "names-es", "To start");
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  setLocale("es");
  await el.updateComplete;
  expect(bottomMessage(el)).toBe(
    "1 corrección ha perdido el nombre escrito en un idioma que ahora fija la carpeta incluida.",
  );
});

it("says in Spanish that the included folder sets a fixed name", async () => {
  setLocale("es");
  const document = startersFixedInEnglish();
  const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, document)) }));
  await pick(el, "Starters");
  expect(field(el, "wt-input", "names-en").hint).toBe("La carpeta incluida fija este nombre.");
});

/** Every element in `root`, its shadow roots' included, whose own text is `text` and which takes
 * more than a pixel of the page: the visually hidden pattern clips to one. */
function visibleWithText(root: Element, text: string): Element[] {
  const all = (element: Element): Element[] => [
    element,
    ...[...element.children].flatMap(all),
    ...(element.shadowRoot === null ? [] : [...element.shadowRoot.children].flatMap(all)),
  ];
  return all(root).filter((element) => {
    if (element.children.length > 0 || element.textContent!.trim() !== text) return false;
    const box = element.getBoundingClientRect();
    return box.width > 1 && box.height > 1 && element.checkVisibility();
  });
}

for (const [locale, words] of [
  ["en", "The included folder sets this name."],
  ["es", "La carpeta incluida fija este nombre."],
] as const)
  it(`shows why a fixed name is locked under its field, in ${locale}, read once by a screen reader`, async () => {
    setLocale(locale);
    const document = startersFixedInEnglish();
    const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, document)) }));
    await pick(el, "Starters");
    const shown = visibleWithText(form(el), words);
    expect(shown).toHaveLength(1);
    const locked = field(el, "wt-input", "names-en").getBoundingClientRect();
    const next = field(el, "wt-input", "names-es").getBoundingClientRect();
    const note = shown[0]!.getBoundingClientRect();
    expect(note.top).toBeGreaterThanOrEqual(locked.bottom);
    expect(note.bottom).toBeLessThanOrEqual(next.top);
    // The field's own description already says it.
    expect(shown[0]!.closest('[aria-hidden="true"]')).not.toBeNull();
    const inputRoot = field(el, "wt-input", "names-en").shadowRoot!;
    const input = inputRoot.querySelector("input")!;
    expect(
      input
        .getAttribute("aria-describedby")!
        .split(" ")
        .map((id) => inputRoot.getElementById(id)!.textContent!.trim()),
    ).toEqual([words]);
  });

it("keeps staged changes and what is being typed when reloaded onto a newer live version", async () => {
  const data = new LiveData();
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3))
    .mockResolvedValue(live(4, lunch("Broth")));
  const el = await mount(stubApi({ liveData: data, getLiveMenu }));
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await pick(el, "Salad");
  await type(el, "wt-input", "name", "");
  await press(el, "review");
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
  expect(treeLabels(el)).toContain("Broth");
  expect(changedDot(el, "Broth")).not.toBeNull();
  expect(el.changes).toEqual([{ target: soup, field: "price", value: "4.00" }]);
  expect(field(el, "wt-input", "name").value).toBe("");
  expect(field(el, "wt-input", "name").error).toBe(EMPTY_REQUIRED);
});

it("shows a newer live value in a field set back to the live one", async () => {
  const data = new LiveData();
  const newer = lunch();
  newer.offers["mi-soup"]!.unitPrice = "3.50";
  const getLiveMenu = vi.fn().mockResolvedValueOnce(live(3)).mockResolvedValueOnce(live(4, newer));
  const el = await mount(stubApi({ liveData: data, getLiveMenu }));
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await type(el, "wt-price-input", "price", "3");
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await vi.waitFor(() => expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu"));
  expect(field(el, "wt-price-input", "price").value).toBe("3.50");
  expect(el.changes).toEqual([]);
});

it("forgets the typing behind a change a newer version drops", async () => {
  const data = new LiveData();
  const newer = lunch();
  newer.offers["mi-soup"]!.offeredModifiers = [];
  let current = live(3);
  const getLiveMenu = vi.fn(async () => current);
  const el = await mount(stubApi({ liveData: data, getLiveMenu }));
  await pick(el, "Toppings");
  await type(el, "wt-input", "name", "Add-ons");
  await pick(el, "Soup");
  await type(el, "wt-input", "name", "Broth");
  current = live(4, newer);
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
  expect(el.changes).toEqual([{ target: soup, field: "name", value: "Broth" }]);
  expect(field(el, "wt-input", "name").value).toBe("Broth");
  expect(treeLabels(el)).not.toContain("Toppings");
  current = live(5);
  data.invalidate([{ type: "menu_versions", id: "v-5" }]);
  await vi.waitFor(() => expect(refusalsIn(el)).toBe(newerNotice(5)));
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
  await press(el, "reload");
  expect(modal(el).heading).toBe("Patch version 5 of Lunch Menu");
  await pick(el, "Toppings");
  expect(field(el, "wt-input", "name").value).toBe("Toppings");
});

it("keeps following the live menu, and its staged changes, when moved on the page", async () => {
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
  await reloadOnto(el, 4);
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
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
  let finish!: (value: PatchDraftAnswer) => void;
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

/** The bottom message without the sentences saying what newer versions and removed languages
 * took, which follow everything else in it. */
const refusalsIn = (el: MenuPatchDialog) =>
  [droppedNote(el), trimmedNote(el), folderNote(el)]
    .reduce<string>(
      (message, note) => (note === null ? message : message.replace(note, "")),
      bottomMessage(el),
    )
    .trim();

/** The bottom message's sentence saying how many changes newer versions dropped, if any. */
const droppedNote = (el: MenuPatchDialog) =>
  /\d+ changes? no longer fits? the live version and (?:was|were) dropped\./.exec(
    bottomMessage(el),
  )?.[0] ?? null;

/** The bottom message's sentence saying how many changes a removed language cut, if any. */
const trimmedNote = (el: MenuPatchDialog) =>
  /\d+ changes? lost what was typed in a language that was removed\./.exec(
    bottomMessage(el),
  )?.[0] ?? null;

/** The bottom message's sentence saying how many changes lost a name a folder now sets, if any. */
const folderNote = (el: MenuPatchDialog) =>
  /\d+ changes? lost the name typed in a language the included folder now sets\./.exec(
    bottomMessage(el),
  )?.[0] ?? null;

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
    "The next normal publish from the products puts the old values back unless you fix the products too.",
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

it("puts the changes live against the version read, then says so and closes", async () => {
  const api = stubApi();
  const el = await mount(api);
  const patchedEvents: MenuPatchResult[] = [];
  el.addEventListener("wt-menu-patched", (event) => patchedEvents.push(event.detail));
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  await press(el, "put-live");
  expect(api.patchLiveMenu).toHaveBeenCalledWith("menu-lunch", {
    baseVersionId: "v-3",
    changes: [{ target: soup, field: "price", value: "4.00" }],
  });
  expect(patchedEvents).toEqual([patched]);
  expect(el.open).toBe(false);
  expect(modal(el).open).toBe(false);
});

it("goes quiet and puts nothing live when reloaded onto a newer version that holds the change", async () => {
  const data = new LiveData();
  const newer = lunch();
  newer.offers["mi-soup"]!.unitPrice = "4.00";
  const getLiveMenu = vi.fn().mockResolvedValueOnce(live(3)).mockResolvedValue(live(4, newer));
  const api = stubApi({ liveData: data, getLiveMenu });
  const el = await mount(api);
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
  expect(el.changes).toEqual([]);
  expect(el.shadowRoot!.activeElement).toBe(footerButton(el, "close"));
  expect(footerButton(el, "review")!.disabled).toBe(true);
  expect(footerButton(el, "review")!.variant).toBe("secondary");
  footerButton(el, "review")!.dispatchEvent(new MouseEvent("click"));
  await flush(el);
  expect(api.patchLiveMenu).not.toHaveBeenCalled();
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

it("lets go of a refused change a newer version already holds, showing the live value", async () => {
  const newer = lunch();
  newer.offers["mi-salad"]!.kitchenName = "SALAD";
  const getLiveMenu = vi.fn().mockResolvedValueOnce(live(3)).mockResolvedValue(live(4, newer));
  const data = new LiveData();
  const el = await mount(
    stubApi({
      liveData: data,
      getLiveMenu,
      patchLiveMenu: vi.fn(async () => {
        throw refusal("menu_patch.invalid", { change: 0, field: "kitchenName" });
      }),
    }),
  );
  await pick(el, "Salad");
  await type(el, "wt-input", "kitchen-name", "SALAD");
  await press(el, "review");
  await press(el, "put-live");
  expect(field(el, "wt-input", "kitchen-name").error).toBe("Check this value.");
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  expect(el.changes).toEqual([]);
  expect(field(el, "wt-input", "kitchen-name").error).toBe("");
  expect(node(el, "Salad").querySelector('[data-test="needs-correcting"]')).toBeNull();
  expect(bottomMessage(el)).toBe("");
});

it("takes away a refusal under a language the venue switches off", async () => {
  const el = await mount(
    stubApi({
      patchLiveMenu: vi.fn(async () => {
        throw refusal("menu_patch.invalid", { change: 0, field: "description" });
      }),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-input", "description-en", "Hot");
  await type(el, "wt-input", "description-es", "Served hot");
  await press(el, "review");
  await press(el, "put-live");
  expect(bottomMessage(el)).toBe("Invalid fields in Soup.");
  setContentLanguages({ defaultLanguage: "es", languages: ["es"] });
  await el.updateComplete;
  expect(el.changes).toEqual([{ target: soup, field: "description", value: { es: "Served hot" } }]);
  expect(node(el, "Soup").querySelector('[data-test="needs-correcting"]')).toBeNull();
  expect(refusalsIn(el)).toBe("");
});

it("shows the refusal's own reason under the first language of a translated field", async () => {
  const el = await mount(
    stubApi({
      patchLiveMenu: vi.fn(async () => {
        throw refusal("menu_patch.invalid", {
          change: 0,
          field: "customerName",
          reason: "content.translation_required",
        });
      }),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-input", "customer-name-en", "Daily soup");
  await press(el, "review");
  await press(el, "put-live");
  expect(field(el, "wt-input", "customer-name-en").error).toBe(
    codeMessage("content.translation_required"),
  );
  expect(field(el, "wt-input", "customer-name-es").error).toBe("");
});

it("explains a refusal that names no field shown, at the bottom, and keeps Put live working", async () => {
  for (const [error, message] of [
    [
      refusal("menu_patch.unchanged", { menuId: "menu-lunch" }),
      codeMessage("menu_patch.unchanged"),
    ],
    [
      refusal("menu_patch.not_published", { menuId: "menu-lunch" }),
      codeMessage("menu_patch.not_published"),
    ],
    [
      refusal("menu_patch.invalid", { change: 0, field: "target" }),
      "One of these changes no longer fits the live menu, for example because the venue's languages changed while you were editing. Nothing was put live. Reload reads the live menu and languages again and checks each change: it drops each one that does not fit, says how many, and keeps the rest.",
    ],
    [new Error("the box is unreachable"), codeMessage("server.internal")],
  ] as const) {
    const el = await mount(stubApi({ patchLiveMenu: vi.fn().mockRejectedValue(error) }));
    await pick(el, "Soup");
    await type(el, "wt-price-input", "price", "4");
    await press(el, "review");
    await press(el, "put-live");
    expect(bottomMessage(el)).toBe(message);
    // Of these refusals, only the change that no longer fits offers Reload.
    expect(footerButton(el, "reload") !== null).toBe(message.startsWith("One of these changes"));
    expect(reviewLines(el)).toEqual(["Soup: Price €3.00 → €4.00"]);
    expect(footerButton(el, "put-live")!.disabled).toBe(false);
    expect(el.open).toBe(true);
    cleanupWidgets();
  }
});

it("offers to reload onto a newer live version, keeping what still fits and counting the rest", async () => {
  const newer = lunch();
  newer.offers["mi-soup"]!.offeredModifiers = [];
  const getLiveMenu = vi.fn().mockResolvedValueOnce(live(3)).mockResolvedValueOnce(live(4, newer));
  const patchLiveMenu = vi
    .fn()
    .mockRejectedValueOnce(
      refusal("menu_patch.base_changed", {
        menuId: "menu-lunch",
        baseVersionId: "v-3",
        liveVersionId: "v-4",
        liveNumber: 4,
      }),
    )
    .mockResolvedValueOnce(patched);
  const el = await mount(stubApi({ getLiveMenu, patchLiveMenu }));
  await pick(el, "Toppings");
  await type(el, "wt-input", "name", "Add-ons");
  await pick(el, "Salad");
  await type(el, "wt-input", "name", "Green salad");
  await press(el, "review");
  await press(el, "put-live");
  expect(bottomMessage(el)).toBe(
    "Version 4 went live while you were patching. Changes that still fit can be kept.",
  );
  expect(droppedNote(el)).toBeNull();
  await press(el, "reload");
  expect(getLiveMenu).toHaveBeenCalledTimes(2);
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
  expect(droppedNote(el)).toBe("1 change no longer fits the live version and was dropped.");
  expect(refusalsIn(el)).toBe("");
  expect(footerButton(el, "reload")).toBeNull();
  expect(el.changes).toEqual([
    { target: { kind: "offer", menuItemId: "mi-salad" }, field: "name", value: "Green salad" },
  ]);
  await press(el, "review");
  await press(el, "put-live");
  expect(patchLiveMenu).toHaveBeenLastCalledWith("menu-lunch", {
    baseVersionId: "v-4",
    changes: [
      { target: { kind: "offer", menuItemId: "mi-salad" }, field: "name", value: "Green salad" },
    ],
  });
});

it("keeps a refused field's own text through a reload", async () => {
  const getLiveMenu = vi.fn().mockResolvedValueOnce(live(3)).mockResolvedValueOnce(live(4));
  const el = await mount(
    stubApi({
      getLiveMenu,
      patchLiveMenu: vi.fn().mockRejectedValue(
        refusal("menu_patch.base_changed", {
          menuId: "menu-lunch",
          baseVersionId: "v-3",
          liveVersionId: "v-4",
          liveNumber: 4,
        }),
      ),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  await press(el, "put-live");
  await press(el, "keep-editing");
  await pick(el, "Salad");
  await type(el, "wt-input", "name", "");
  await press(el, "reload");
  expect(droppedNote(el)).toBeNull();
  expect(field(el, "wt-input", "name").value).toBe("");
  expect(field(el, "wt-input", "name").error).toBe(EMPTY_REQUIRED);
  expect(el.changes).toEqual([{ target: soup, field: "price", value: "4.00" }]);
});

function reloadMessage(el: MenuPatchDialog) {
  return el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")?.textContent?.trim();
}

it("explains a reload that fails and offers it again", async () => {
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3))
    .mockRejectedValueOnce(new Error("the box is unreachable"))
    .mockResolvedValueOnce(live(4));
  const el = await mount(
    stubApi({
      getLiveMenu,
      patchLiveMenu: vi.fn().mockRejectedValue(
        refusal("menu_patch.base_changed", {
          menuId: "menu-lunch",
          baseVersionId: "v-3",
          liveVersionId: "v-4",
          liveNumber: 4,
        }),
      ),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  await press(el, "put-live");
  await press(el, "reload");
  expect(bottomMessage(el)).toBe(
    `Version 4 went live while you were patching. Changes that still fit can be kept.`,
  );
  expect(footerButton(el, "reload")).not.toBeNull();
  expect(reloadMessage(el)).toBe(t("menus.structure_error"));
  el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await flush(el);
  expect(reloadMessage(el)).toBeUndefined();
  expect(getLiveMenu).toHaveBeenCalledTimes(3);
  expect(bottomMessage(el)).toBe("");
});

it("says when reloading onto a newer live version that arrived on its own drops changes", async () => {
  const data = new LiveData();
  const newer = lunch();
  newer.offers["mi-soup"]!.offeredModifiers = [];
  const getLiveMenu = vi.fn().mockResolvedValueOnce(live(3)).mockResolvedValue(live(4, newer));
  const el = await mount(stubApi({ liveData: data, getLiveMenu }));
  await pick(el, "Toppings");
  await type(el, "wt-input", "name", "Add-ons");
  await pick(el, "Bread");
  await type(el, "wt-input", "name", "Toast");
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
  expect(droppedNote(el)).toBe("2 changes no longer fit the live version and were dropped.");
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

it("ignores a refusal or a reload once the dialog has closed", async () => {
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
  refuse(refusal("menu_patch.unchanged", { menuId: "menu-lunch" }));
  await flush(el);
  el.open = true;
  await flush(el);
  expect(footerButton(el, "review")).not.toBeNull();
  expect(bottomMessage(el)).toBe("");

  let reread!: (value: PatchDraftAnswer) => void;
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3))
    .mockReturnValueOnce(new Promise((resolve) => (reread = resolve)));
  const other = await mount(
    stubApi({
      getLiveMenu,
      patchLiveMenu: vi.fn().mockRejectedValue(
        refusal("menu_patch.base_changed", {
          menuId: "menu-lunch",
          baseVersionId: "v-3",
          liveVersionId: "v-4",
          liveNumber: 4,
        }),
      ),
    }),
  );
  await pick(other, "Soup");
  await type(other, "wt-price-input", "price", "4");
  await press(other, "review");
  await press(other, "put-live");
  await press(other, "reload");
  other.open = false;
  await flush(other);
  reread(live(4));
  await flush(other);
  expect(other.changes).toEqual([]);
  expect(modal(other).heading).toBe("");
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

it("stops holding back Review for a refused field whose item a newer version no longer has", async () => {
  const data = new LiveData();
  const newer = lunch();
  newer.root.members = newer.root.members.slice(1);
  const getLiveMenu = vi.fn().mockResolvedValueOnce(live(3)).mockResolvedValue(live(4, newer));
  const el = await mount(stubApi({ liveData: data, getLiveMenu }));
  await pick(el, "Salad");
  await type(el, "wt-input", "name", "");
  await pick(el, "Lemonade");
  await type(el, "wt-input", "name", "Lemon soda");
  await press(el, "review");
  expect(footerButton(el, "review")!.disabled).toBe(true);
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
  expect(footerButton(el, "review")!.disabled).toBe(false);
  expect(refusalsIn(el)).toBe("");
});

it("drops a failed reload's message once a version newer than the refusal named arrives, then reloads onto it", async () => {
  const data = new LiveData();
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3))
    .mockRejectedValueOnce(new Error("the box is unreachable"))
    .mockResolvedValue(live(5));
  const el = await mount(
    stubApi({
      liveData: data,
      getLiveMenu,
      patchLiveMenu: vi.fn().mockRejectedValue(
        refusal("menu_patch.base_changed", {
          menuId: "menu-lunch",
          baseVersionId: "v-3",
          liveVersionId: "v-4",
          liveNumber: 4,
        }),
      ),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  await press(el, "put-live");
  await press(el, "reload");
  expect(reloadMessage(el)).toBe(t("menus.structure_error"));
  data.invalidate([{ type: "menu_versions", id: "v-5" }]);
  await vi.waitFor(() => expect(bottomMessage(el)).toBe(newerNotice(5)));
  expect(reloadMessage(el)).toBeUndefined();
  expect(modal(el).heading).toBe("Patch version 3 of Lunch Menu");
  await press(el, "reload");
  expect(modal(el).heading).toBe("Patch version 5 of Lunch Menu");
  expect(bottomMessage(el)).toBe("");
  expect(footerButton(el, "reload")).toBeNull();
});

it("keeps the newer-version refusal when the same version is read again", async () => {
  const data = new LiveData();
  const getLiveMenu = vi.fn().mockResolvedValueOnce(live(3)).mockResolvedValueOnce(live(3));
  const el = await mount(
    stubApi({
      liveData: data,
      getLiveMenu,
      patchLiveMenu: vi.fn().mockRejectedValue(
        refusal("menu_patch.base_changed", {
          menuId: "menu-lunch",
          baseVersionId: "v-3",
          liveVersionId: "v-4",
          liveNumber: 4,
        }),
      ),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  await press(el, "put-live");
  data.invalidate([{ type: "menu_versions", id: "v-3" }]);
  await vi.waitFor(() => expect(getLiveMenu).toHaveBeenCalledTimes(2));
  await flush(el);
  expect(footerButton(el, "reload")).not.toBeNull();
});

it("counts as text let go a change typed only in a language the venue's content languages remove", async () => {
  const document = lunch();
  const drinks = document.root.members[1] as Extract<
    MenuDocument["root"]["members"][number],
    { kind: "section" }
  >;
  drinks.names = { en: "Bar", es: "Soft drinks" };
  drinks.fixed = { names: { en: "Bar" } };
  const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, document)) }));
  await pick(el, "Drinks");
  await type(el, "wt-input", "names-es", "Glasses");
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  expect(el.changes).toHaveLength(2);
  setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
  await el.updateComplete;
  expect(el.changes).toEqual([{ target: soup, field: "price", value: "4.00" }]);
  expect(droppedNote(el)).toBeNull();
  expect(trimmedNote(el)).toBe("1 change lost what was typed in a language that was removed.");
});

for (const [width, height] of [
  [1280, 600],
  [390, 844],
] as const)
  it(`says what a removed language took where someone working low in the form sees it, at ${width}×${height}`, async () => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, height);
    try {
      const el = await mount();
      await pick(el, "Soup");
      await type(el, "wt-input", "customer-name-es", "House soup");
      await type(el, "wt-price-input", "price", "4");
      const body = modal(el).shadowRoot!.querySelector<HTMLElement>(".body")!;
      const scroller = width > 400 ? form(el) : body;
      await vi.waitFor(() => expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight));
      scroller.scrollTop = scroller.scrollHeight;
      setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
      await el.updateComplete;
      await modal(el).updateComplete;
      const sentence = "1 change lost what was typed in a language that was removed.";
      const message = modal(el).shadowRoot!.querySelector<HTMLElement>(".footer > .form-message");
      expect(message?.textContent).toContain(sentence);
      const box = message!.getBoundingClientRect();
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
      await press(el, "review");
      expect(el.shadowRoot!.querySelector('[data-test="review-step"]')).not.toBeNull();
      expect(bottomMessage(el)).toContain(sentence);
    } finally {
      await page.viewport(before.width, before.height);
    }
  });

it("forgets and counts an error in a language the venue switches off", async () => {
  const document = lunch();
  const drinks = document.root.members[1] as Extract<
    MenuDocument["root"]["members"][number],
    { kind: "section" }
  >;
  drinks.names = { en: "Bar", es: "Soft drinks" };
  delete drinks.fixed;
  const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, document)) }));
  await pick(el, "Drinks");
  await type(el, "wt-input", "names-es", "x".repeat(5000));
  await press(el, "review");
  expect(field(el, "wt-input", "names-es").error).not.toBe("");
  expect(bottomMessage(el)).not.toBe("");
  expect(el.changes).toEqual([]);
  setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
  await el.updateComplete;
  expect(refusalsIn(el)).toBe("");
  expect(droppedNote(el)).toBeNull();
  expect(trimmedNote(el)).toBe("1 change lost what was typed in a language that was removed.");
});

it("shows a refusal for a change the venue's content languages drop while it is being sent", async () => {
  const document = lunch();
  const drinks = document.root.members[1] as Extract<
    MenuDocument["root"]["members"][number],
    { kind: "section" }
  >;
  drinks.names = { en: "Bar", es: "Soft drinks" };
  drinks.fixed = { names: { en: "Bar" } };
  let refuse!: (error: Error) => void;
  const el = await mount(
    stubApi({
      getLiveMenu: vi.fn(async () => live(3, document)),
      patchLiveMenu: vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))),
    }),
  );
  const failures: unknown[] = [];
  const record = (event: PromiseRejectionEvent) => {
    event.preventDefault();
    failures.push(event.reason);
  };
  window.addEventListener("unhandledrejection", record);
  try {
    await pick(el, "Drinks");
    await type(el, "wt-input", "names-es", "Glasses");
    await press(el, "review");
    await press(el, "put-live");
    setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
    await el.updateComplete;
    refuse(refusal("menu_patch.invalid", { change: 0, field: "names" }));
    await flush(el);
    await flush(el);
    expect(failures).toEqual([]);
    expect(el.shadowRoot!.querySelector('[data-test="review-step"]')).toBeNull();
    expect(form(el).querySelector("h3")!.textContent!.trim()).toBe("Drinks");
    expect(droppedNote(el)).toBeNull();
    expect(trimmedNote(el)).toBe("1 change lost what was typed in a language that was removed.");
    expect(refusalsIn(el)).toBe("");
  } finally {
    window.removeEventListener("unhandledrejection", record);
  }
});

it("keeps a field's refusal for when the form is back after a read fails during the send, and applies what waited for the answer", async () => {
  const document = lunch();
  document.offers["mi-soup"]!.description = { en: "Old soup", es: "Stale soup" };
  const data = new LiveData();
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3, document))
    .mockRejectedValueOnce(new Error("the box is unreachable"))
    .mockResolvedValue(live(3, document));
  let refuse!: (error: Error) => void;
  const el = await mount(
    stubApi({
      liveData: data,
      getLiveMenu,
      patchLiveMenu: vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))),
    }),
  );
  const failures: unknown[] = [];
  const record = (event: PromiseRejectionEvent) => {
    event.preventDefault();
    failures.push(event.reason);
  };
  window.addEventListener("unhandledrejection", record);
  try {
    await pick(el, "Soup");
    await type(el, "wt-input", "description-en", "Hot");
    await type(el, "wt-input", "description-es", "Served hot");
    await pick(el, "Salad");
    await type(el, "wt-input", "kitchen-name", "SALAD");
    await press(el, "review");
    await press(el, "put-live");
    data.invalidate([{ type: "menu_versions", id: "v-3" }]);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector('[data-test="read-error"]')).not.toBeNull(),
    );
    setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
    await el.updateComplete;
    refuse(refusal("menu_patch.invalid", { change: 1, field: "kitchenName" }));
    await flush(el);
    await flush(el);
    expect(failures).toEqual([]);
    expect(el.changes).toEqual([
      { target: soup, field: "description", value: { en: "Hot" } },
      { target: { kind: "offer", menuItemId: "mi-salad" }, field: "kitchenName", value: "SALAD" },
    ]);
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="read-error"] wt-button')!.click();
    await vi.waitFor(() => expect(form(el)).not.toBeNull());
    expect(form(el).querySelector("h3")!.textContent!.trim()).toBe("Salad");
    expect(field(el, "wt-input", "kitchen-name").error).toBe("Check this value.");
    expect(refusalsIn(el)).toBe("Invalid fields in Salad.");
    expect(trimmedNote(el)).toBe("1 change lost what was typed in a language that was removed.");
  } finally {
    window.removeEventListener("unhandledrejection", record);
  }
});

it("offers a newer live version that arrives while a patch is being sent, once it is refused", async () => {
  const data = new LiveData();
  const getLiveMenu = vi.fn().mockResolvedValueOnce(live(3)).mockResolvedValue(live(4));
  let refuse!: (error: Error) => void;
  const el = await mount(
    stubApi({
      liveData: data,
      getLiveMenu,
      patchLiveMenu: vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await pick(el, "Salad");
  await type(el, "wt-input", "kitchen-name", "SALAD");
  await press(el, "review");
  await press(el, "put-live");
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await vi.waitFor(() => expect(getLiveMenu).toHaveBeenCalledTimes(2));
  await flush(el);
  expect(modal(el).heading).toBe("Patch version 3 of Lunch Menu");
  refuse(refusal("menu_patch.invalid", { change: 1, field: "kitchenName" }));
  await reloadOnto(el, 4);
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
  expect(field(el, "wt-input", "kitchen-name").error).toBe("Check this value.");
  expect(el.changes).toEqual([
    { target: soup, field: "price", value: "4.00" },
    { target: { kind: "offer", menuItemId: "mi-salad" }, field: "kitchenName", value: "SALAD" },
  ]);
});

/** The lunch menu without Salad. */
function withoutSalad(): MenuDocument {
  const document = lunch();
  const starters = document.root.members[0] as Extract<
    MenuDocument["root"]["members"][number],
    { kind: "section" }
  >;
  starters.members = starters.members.filter(
    (member) => member.kind !== "product" || member.menuItemId !== "mi-salad",
  );
  delete document.offers["mi-salad"];
  return document;
}

it("counts a refused change as dropped when a newer version held during the send removes its item", async () => {
  const data = new LiveData();
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3))
    .mockResolvedValue(live(4, withoutSalad()));
  let refuse!: (error: Error) => void;
  const el = await mount(
    stubApi({
      liveData: data,
      getLiveMenu,
      patchLiveMenu: vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await pick(el, "Salad");
  await type(el, "wt-input", "kitchen-name", "SALAD");
  await press(el, "review");
  await press(el, "put-live");
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await vi.waitFor(() => expect(getLiveMenu).toHaveBeenCalledTimes(2));
  await flush(el);
  refuse(refusal("menu_patch.invalid", { change: 1, field: "kitchenName" }));
  await reloadOnto(el, 4);
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
  await flush(el);
  expect(treeLabels(el)).not.toContain("Salad");
  expect(el.changes).toEqual([{ target: soup, field: "price", value: "4.00" }]);
  expect(droppedNote(el)).toBe("1 change no longer fits the live version and was dropped.");
  expect(refusalsIn(el)).toBe("");
  expect(footerButton(el, "review")!.disabled).toBe(false);
});

it("counts a field showing an error as dropped when reloaded onto a newer version without its item", async () => {
  const data = new LiveData();
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3))
    .mockResolvedValue(live(4, withoutSalad()));
  const el = await mount(stubApi({ liveData: data, getLiveMenu }));
  await pick(el, "Salad");
  await type(el, "wt-input", "name", "");
  await press(el, "review");
  expect(bottomMessage(el)).toBe("Invalid fields in Salad.");
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
  expect(droppedNote(el)).toBe("1 change no longer fits the live version and was dropped.");
  expect(refusalsIn(el)).toBe("");
});

it("keeps a newer version held during the send when the content languages change after it", async () => {
  const data = new LiveData();
  const getLiveMenu = vi.fn().mockResolvedValueOnce(live(3)).mockResolvedValue(live(4));
  let refuse!: (error: Error) => void;
  const el = await mount(
    stubApi({
      liveData: data,
      getLiveMenu,
      patchLiveMenu: vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  await press(el, "put-live");
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await vi.waitFor(() => expect(getLiveMenu).toHaveBeenCalledTimes(2));
  await flush(el);
  setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
  await el.updateComplete;
  expect(modal(el).heading).toBe("Patch version 3 of Lunch Menu");
  refuse(refusal("menu_patch.unchanged", { menuId: "menu-lunch" }));
  await flush(el);
  await flush(el);
  expect(bottomMessage(el)).toBe(`${codeMessage("menu_patch.unchanged")} ${newerNotice(4)}`);
  await reloadOnto(el, 4);
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
});

it("keeps correcting the version read when a newer one goes live with changes staged, and says so", async () => {
  const data = new LiveData();
  const newer = lunch();
  newer.offers["mi-soup"]!.unitPrice = "5.00";
  let current = live(3);
  const getLiveMenu = vi.fn(async () => current);
  const patchLiveMenu = vi.fn().mockRejectedValue(
    refusal("menu_patch.base_changed", {
      menuId: "menu-lunch",
      baseVersionId: "v-3",
      liveVersionId: "v-4",
      liveNumber: 4,
    }),
  );
  const el = await mount(stubApi({ liveData: data, getLiveMenu, patchLiveMenu }));
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  current = live(4, newer);
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await vi.waitFor(() => expect(getLiveMenu).toHaveBeenCalledTimes(2));
  await flush(el);
  expect(modal(el).heading).toBe("Patch version 3 of Lunch Menu");
  expect(reviewLines(el)).toEqual(["Soup: Price €3.00 → €4.00"]);
  const notice = "Version 4 went live while you were patching. Changes that still fit can be kept.";
  expect(bottomMessage(el)).toBe(notice);
  expect(footerButton(el, "reload")).not.toBeNull();
  await press(el, "put-live");
  expect(patchLiveMenu).toHaveBeenCalledWith("menu-lunch", {
    baseVersionId: "v-3",
    changes: [{ target: soup, field: "price", value: "4.00" }],
  });
  expect(bottomMessage(el)).toBe(notice);
  await press(el, "reload");
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
  expect(el.shadowRoot!.querySelector('[data-test="review-step"]')).toBeNull();
  expect(el.changes).toEqual([{ target: soup, field: "price", value: "4.00" }]);
  expect(bottomMessage(el)).toBe("");
  expect(footerButton(el, "reload")).toBeNull();
});

it("never moves back to an older version that a delayed Reload reads", async () => {
  const data = new LiveData();
  let answerReload!: (value: PatchDraftAnswer) => void;
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3))
    .mockReturnValueOnce(new Promise((resolve) => (answerReload = resolve)))
    .mockResolvedValue(live(5));
  const el = await mount(
    stubApi({
      liveData: data,
      getLiveMenu,
      patchLiveMenu: vi.fn().mockRejectedValue(
        refusal("menu_patch.base_changed", {
          menuId: "menu-lunch",
          baseVersionId: "v-3",
          liveVersionId: "v-4",
          liveNumber: 4,
        }),
      ),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  await press(el, "put-live");
  await press(el, "reload");
  data.invalidate([{ type: "menu_versions", id: "v-5" }]);
  await vi.waitFor(() => expect(getLiveMenu).toHaveBeenCalledTimes(3));
  await flush(el);
  answerReload(live(4));
  await flush(el);
  expect(modal(el).heading).toBe("Patch version 5 of Lunch Menu");
  expect(el.changes).toEqual([{ target: soup, field: "price", value: "4.00" }]);
  expect(bottomMessage(el)).toBe("");
});

it("goes back to editing, saying why, when a removed language leaves the review step nothing to put live", async () => {
  const document = lunch();
  const drinks = document.root.members[1] as Extract<
    MenuDocument["root"]["members"][number],
    { kind: "section" }
  >;
  drinks.names = { en: "Bar", es: "Soft drinks" };
  drinks.fixed = { names: { en: "Bar" } };
  const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, document)) }));
  await pick(el, "Drinks");
  await type(el, "wt-input", "names-es", "Glasses");
  await press(el, "review");
  expect(el.shadowRoot!.querySelector('[data-test="review-step"]')).not.toBeNull();
  setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
  await flush(el);
  expect(el.changes).toEqual([]);
  expect(el.shadowRoot!.querySelector('[data-test="review-step"]')).toBeNull();
  expect(footerButton(el, "put-live")).toBeNull();
  expect(form(el).querySelector("h3")!.textContent!.trim()).toBe("Drinks");
  expect(trimmedNote(el)).toBe("1 change lost what was typed in a language that was removed.");
  expect(el.shadowRoot!.activeElement).toBe(footerButton(el, "close"));
});

it("retires a no-longer-fits refusal once the content languages drop the change it was about", async () => {
  const document = lunch();
  const drinks = document.root.members[1] as Extract<
    MenuDocument["root"]["members"][number],
    { kind: "section" }
  >;
  drinks.names = { en: "Bar", es: "Soft drinks" };
  drinks.fixed = { names: { en: "Bar" } };
  const patchLiveMenu = vi.fn(async () => {
    throw refusal("menu_patch.invalid", { change: 0, field: "target" });
  });
  const el = await mount(
    stubApi({ getLiveMenu: vi.fn(async () => live(3, document)), patchLiveMenu }),
  );
  await pick(el, "Drinks");
  await type(el, "wt-input", "names-es", "Glasses");
  await press(el, "review");
  await press(el, "put-live");
  expect(bottomMessage(el)).toContain("no longer fits");
  setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
  await flush(el);
  expect(el.changes).toEqual([]);
  expect(refusalsIn(el)).toBe("");
  expect(footerButton(el, "put-live")).toBeNull();
  expect(footerButton(el, "review")!.disabled).toBe(true);
  expect(footerButton(el, "review")!.variant).toBe("secondary");
  footerButton(el, "review")!.dispatchEvent(new MouseEvent("click"));
  await flush(el);
  expect(el.shadowRoot!.querySelector('[data-test="review-step"]')).toBeNull();
  expect(patchLiveMenu).toHaveBeenCalledTimes(1);
  expect(droppedNote(el)).toBeNull();
  expect(trimmedNote(el)).toBe("1 change lost what was typed in a language that was removed.");
});

it("leaves a typed value alone when the version shown is delivered again", async () => {
  const data = new LiveData();
  const getLiveMenu = vi.fn(async () => live());
  const el = await mount(stubApi({ liveData: data, getLiveMenu }));
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "3");
  expect(field(el, "wt-price-input", "price").value).toBe("3");
  data.invalidate([{ type: "menu_versions", id: "v-3" }]);
  await vi.waitFor(() => expect(getLiveMenu).toHaveBeenCalledTimes(2));
  await flush(el);
  expect(field(el, "wt-price-input", "price").value).toBe("3");
});

it("moves onto the version a Reload reads even when the read comes back during a send", async () => {
  let answerReload!: (value: PatchDraftAnswer) => void;
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3))
    .mockReturnValueOnce(new Promise((resolve) => (answerReload = resolve)));
  const baseChanged = refusal("menu_patch.base_changed", {
    menuId: "menu-lunch",
    baseVersionId: "v-3",
    liveVersionId: "v-4",
    liveNumber: 4,
  });
  let refuseSecond!: (error: Error) => void;
  const patchLiveMenu = vi
    .fn()
    .mockRejectedValueOnce(baseChanged)
    .mockReturnValueOnce(new Promise((_resolve, reject) => (refuseSecond = reject)));
  const el = await mount(stubApi({ getLiveMenu, patchLiveMenu }));
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  await press(el, "put-live");
  await press(el, "reload");
  await press(el, "put-live");
  expect(patchLiveMenu).toHaveBeenCalledTimes(2);
  answerReload(live(4));
  await flush(el);
  refuseSecond(baseChanged);
  await flush(el);
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
  expect(el.changes).toEqual([{ target: soup, field: "price", value: "4.00" }]);
  expect(bottomMessage(el)).toBe("");
});

it("keeps focus inside the dialog when Reload takes it back to editing", async () => {
  const getLiveMenu = vi.fn().mockResolvedValueOnce(live(3)).mockResolvedValue(live(4));
  const el = await mount(
    stubApi({
      getLiveMenu,
      patchLiveMenu: vi.fn().mockRejectedValue(
        refusal("menu_patch.base_changed", {
          menuId: "menu-lunch",
          baseVersionId: "v-3",
          liveVersionId: "v-4",
          liveNumber: 4,
        }),
      ),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  await press(el, "put-live");
  footerButton(el, "reload")!.focus();
  await press(el, "reload");
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
  expect(el.shadowRoot!.activeElement).toBe(footerButton(el, "review"));
});

it("retires a no-longer-fits refusal once the change it was about is typed back to the live value", async () => {
  const el = await mount(
    stubApi({
      patchLiveMenu: vi.fn(async () => {
        throw refusal("menu_patch.invalid", { change: 1, field: "target" });
      }),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await pick(el, "Salad");
  await type(el, "wt-input", "kitchen-name", "SALAD");
  await press(el, "review");
  await press(el, "put-live");
  expect(bottomMessage(el)).toContain("no longer fits");
  await press(el, "keep-editing");
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "3");
  expect(bottomMessage(el)).toContain("no longer fits");
  await pick(el, "Salad");
  await type(el, "wt-input", "kitchen-name", "SALAD KITCHEN");
  expect(el.changes).toEqual([]);
  expect(bottomMessage(el)).toBe("");
  expect(footerButton(el, "reload")).toBeNull();
});

it("names the higher of a delivered newer version and the one a refused send names", async () => {
  const data = new LiveData();
  const getLiveMenu = vi.fn().mockResolvedValueOnce(live(3)).mockResolvedValue(live(4));
  const el = await mount(
    stubApi({
      liveData: data,
      getLiveMenu,
      patchLiveMenu: vi.fn().mockRejectedValue(
        refusal("menu_patch.base_changed", {
          menuId: "menu-lunch",
          baseVersionId: "v-3",
          liveVersionId: "v-5",
          liveNumber: 5,
        }),
      ),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await vi.waitFor(() => expect(bottomMessage(el)).toBe(newerNotice(4)));
  await press(el, "put-live");
  expect(bottomMessage(el)).toBe(newerNotice(5));
});

it("keeps a failed Reload's message when the version it offered is delivered again", async () => {
  const before = [innerWidth, innerHeight] as const;
  await page.viewport(390, 700);
  onTestFinished(() => page.viewport(...before));
  const data = new LiveData();
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3))
    .mockResolvedValueOnce(live(4))
    .mockRejectedValueOnce(new Error("the box is unreachable"))
    .mockResolvedValue(live(4));
  const el = await mount(stubApi({ liveData: data, getLiveMenu }));
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await vi.waitFor(() => expect(bottomMessage(el)).toBe(newerNotice(4)));
  await press(el, "reload");
  expect(reloadMessage(el)).toBe(t("menus.structure_error"));
  const panel = el.shadowRoot!.querySelector("[data-first-read-failed]")!;
  await expect
    .poll(() => panel.getBoundingClientRect().bottom)
    .toBeLessThanOrEqual(footerButton(el, "reload")!.getBoundingClientRect().top);
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await vi.waitFor(() => expect(getLiveMenu).toHaveBeenCalledTimes(4));
  await flush(el);
  expect(modal(el).heading).toBe("Patch version 3 of Lunch Menu");
  expect(reloadMessage(el)).toBe(t("menus.structure_error"));
});

/** Pressing Reload, then Put live before the read returns; the read answers version 4 during the
 * send, and `refuseSecond` then answers the send. */
async function reloadThenSend(
  el: MenuPatchDialog,
  answerReload: () => (value: PatchDraftAnswer) => void,
  document = lunch(),
) {
  await press(el, "review");
  await press(el, "put-live");
  await press(el, "reload");
  await press(el, "put-live");
  answerReload()(live(4, document));
  await flush(el);
}

function reloadDuringSend() {
  let answerReload!: (value: PatchDraftAnswer) => void;
  let refuseSecond!: (error: Error) => void;
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3))
    .mockReturnValueOnce(new Promise((resolve) => (answerReload = resolve)));
  const patchLiveMenu = vi
    .fn()
    .mockRejectedValueOnce(
      refusal("menu_patch.base_changed", {
        menuId: "menu-lunch",
        baseVersionId: "v-3",
        liveVersionId: "v-4",
        liveNumber: 4,
      }),
    )
    .mockReturnValueOnce(new Promise((_resolve, reject) => (refuseSecond = reject)));
  return {
    api: stubApi({ getLiveMenu, patchLiveMenu }),
    answerReload: () => answerReload,
    refuseSecond: (error: Error) => refuseSecond(error),
  };
}

it.each([
  ["a network error", () => new Error("the box is unreachable"), "server.internal"],
  [
    "menu_patch.unchanged",
    () => refusal("menu_patch.unchanged", { menuId: "menu-lunch" }),
    "menu_patch.unchanged",
  ],
])(
  "keeps a send's own refusal (%s) when a Reload read during the send moves the draft",
  async (_name, error, code) => {
    const { api, answerReload, refuseSecond } = reloadDuringSend();
    const el = await mount(api);
    await pick(el, "Soup");
    await type(el, "wt-price-input", "price", "4");
    await reloadThenSend(el, answerReload);
    refuseSecond(error());
    await flush(el);
    expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
    expect(el.changes).toEqual([{ target: soup, field: "price", value: "4.00" }]);
    expect(bottomMessage(el)).toBe(codeMessage(code));
  },
);

it("leaves focus on the refused field when a Reload read during the send moves the draft", async () => {
  const { api, answerReload, refuseSecond } = reloadDuringSend();
  const el = await mount(api);
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await pick(el, "Salad");
  await type(el, "wt-input", "kitchen-name", "SALAD");
  await reloadThenSend(el, answerReload);
  refuseSecond(refusal("menu_patch.invalid", { change: 1, field: "kitchenName" }));
  await flush(el);
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
  expect(field(el, "wt-input", "kitchen-name").error).toBe("Check this value.");
  expect(el.shadowRoot!.activeElement).toBe(field(el, "wt-input", "kitchen-name"));
  expect(bottomMessage(el)).toBe("Invalid fields in Salad.");
});

it("shows in a section name's field the live text once a newer version stops fixing the language it put in the staged change", async () => {
  const data = new LiveData();
  const before = lunch();
  (before.root.members[0] as { names: Record<string, string> }).names = {
    en: "Starters",
    es: "First plates",
  };
  let current = live(3, before);
  const el = await mount(stubApi({ liveData: data, getLiveMenu: vi.fn(async () => current) }));
  await pick(el, "Starters");
  await type(el, "wt-input", "names-en", "Openers");
  await type(el, "wt-input", "names-es", "To start");
  current = live(4, startersFixedInEnglish());
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  current = live(5, before);
  data.invalidate([{ type: "menu_versions", id: "v-5" }]);
  await vi.waitFor(() => expect(bottomMessage(el)).toContain(newerNotice(5)));
  await press(el, "reload");
  expect(modal(el).heading).toBe("Patch version 5 of Lunch Menu");
  expect(field(el, "wt-input", "names-en").disabled).toBe(false);
  expect(field(el, "wt-input", "names-en").value).toBe("Starters");
  expect(el.changes).toEqual([
    {
      target: { kind: "section", sectionId: "sec-starters" },
      field: "names",
      value: { en: "Starters", es: "To start" },
    },
  ]);
});

it("keeps a failed Reload's message when the version a refused send named is delivered", async () => {
  const data = new LiveData();
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3))
    .mockRejectedValueOnce(new Error("the box is unreachable"))
    .mockResolvedValue(live(4));
  const el = await mount(
    stubApi({
      liveData: data,
      getLiveMenu,
      patchLiveMenu: vi.fn().mockRejectedValue(
        refusal("menu_patch.base_changed", {
          menuId: "menu-lunch",
          baseVersionId: "v-3",
          liveVersionId: "v-4",
          liveNumber: 4,
        }),
      ),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  await press(el, "put-live");
  await press(el, "reload");
  expect(reloadMessage(el)).toBe(t("menus.structure_error"));
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await vi.waitFor(() => expect(getLiveMenu).toHaveBeenCalledTimes(3));
  await flush(el);
  expect(modal(el).heading).toBe("Patch version 3 of Lunch Menu");
  expect(bottomMessage(el)).toBe(newerNotice(4));
  expect(reloadMessage(el)).toBe(t("menus.structure_error"));
});

it("shows a newer version's folder name in its locked language in a field still showing an error", async () => {
  const data = new LiveData();
  const before = lunch();
  (before.root.members[0] as { names: Record<string, string> }).names = {
    en: "Starters",
    es: "First plates",
  };
  let current = live(3, before);
  const el = await mount(
    stubApi({
      liveData: data,
      getLiveMenu: vi.fn(async () => current),
      patchLiveMenu: vi.fn(async () => {
        throw refusal("menu_patch.invalid", { change: 0, field: "names" });
      }),
    }),
  );
  await pick(el, "Starters");
  await type(el, "wt-input", "names-en", "Openers");
  await type(el, "wt-input", "names-es", "To start");
  await press(el, "review");
  await press(el, "put-live");
  expect(el.changes).toHaveLength(1);
  current = live(4, startersFixedInEnglish());
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  expect(field(el, "wt-input", "names-en").value).toBe("Fixed English");
  await type(el, "wt-input", "names-es", "To kick off");
  expect(field(el, "wt-input", "names-en").value).toBe("Fixed English");
});

it("drops a failed Reload's message once the version it offered is delivered to a draft typed back to live", async () => {
  const data = new LiveData();
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3))
    .mockRejectedValueOnce(new Error("the box is unreachable"))
    .mockResolvedValue(live(4));
  const el = await mount(
    stubApi({
      liveData: data,
      getLiveMenu,
      patchLiveMenu: vi.fn().mockRejectedValue(
        refusal("menu_patch.base_changed", {
          menuId: "menu-lunch",
          baseVersionId: "v-3",
          liveVersionId: "v-4",
          liveNumber: 4,
        }),
      ),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  await press(el, "put-live");
  await press(el, "reload");
  expect(reloadMessage(el)).toBe(t("menus.structure_error"));
  await press(el, "keep-editing");
  await type(el, "wt-price-input", "price", "3");
  expect(el.changes).toEqual([]);
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await vi.waitFor(() => expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu"));
  expect(bottomMessage(el)).toBe("");
  expect(footerButton(el, "reload")).toBeNull();
});

it("keeps a send's refusal naming a later version than a Reload read during the send answered", async () => {
  const { api, answerReload, refuseSecond } = reloadDuringSend();
  const el = await mount(api);
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await reloadThenSend(el, answerReload);
  refuseSecond(
    refusal("menu_patch.base_changed", {
      menuId: "menu-lunch",
      baseVersionId: "v-3",
      liveVersionId: "v-5",
      liveNumber: 5,
    }),
  );
  await flush(el);
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
  expect(el.changes).toEqual([{ target: soup, field: "price", value: "4.00" }]);
  expect(bottomMessage(el)).toBe(newerNotice(5));
  expect(footerButton(el, "reload")).not.toBeNull();
});

it("keeps focus inside the dialog when a Reload read during the send removes the refused field's item", async () => {
  const { api, answerReload, refuseSecond } = reloadDuringSend();
  const el = await mount(api);
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await pick(el, "Salad");
  await type(el, "wt-input", "kitchen-name", "SALAD");
  await reloadThenSend(el, answerReload, withoutSalad());
  refuseSecond(refusal("menu_patch.invalid", { change: 1, field: "kitchenName" }));
  await flush(el);
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
  expect(treeLabels(el)).not.toContain("Salad");
  expect(el.shadowRoot!.activeElement).toBe(footerButton(el, "review"));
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

it("lets go of a refusal under a language the venue switches off, keeping its change staged", async () => {
  const document = lunch();
  document.offers["mi-soup"]!.customerName = { en: "Soup", es: "House soup" };
  const el = await mount(
    stubApi({
      getLiveMenu: vi.fn(async () => live(3, document)),
      patchLiveMenu: vi.fn(async () => {
        throw refusal("menu_patch.invalid", {
          change: 0,
          field: "customerName",
          reason: "content.translation_required",
        });
      }),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-input", "customer-name-es", "Soup of the day");
  await press(el, "review");
  await press(el, "put-live");
  expect(field(el, "wt-input", "customer-name-en").error).toBe(
    codeMessage("content.translation_required"),
  );
  setContentLanguages({ defaultLanguage: "es", languages: ["es"] });
  await el.updateComplete;
  expect(el.changes).toHaveLength(1);
  expect(node(el, "Soup").querySelector('[data-test="needs-correcting"]')).toBeNull();
  expect(bottomMessage(el)).toBe("");
  expect(footerButton(el, "review")!.disabled).toBe(false);
});

it("keeps a translated change in the languages the venue keeps, and counts each change that lost typed text", async () => {
  const document = lunch();
  document.offers["mi-soup"]!.description = { en: "Old soup", es: "Stale soup" };
  const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, document)) }));
  await pick(el, "Soup");
  await type(el, "wt-input", "description-en", "Hot");
  await type(el, "wt-input", "description-es", "Served hot");
  await pick(el, "Salad");
  await type(el, "wt-input", "description-en", "Fresh");
  expect(el.changes).toHaveLength(2);
  setContentLanguages({ defaultLanguage: "es", languages: ["es"] });
  await el.updateComplete;
  expect(el.changes).toEqual([{ target: soup, field: "description", value: { es: "Served hot" } }]);
  expect(droppedNote(el)).toBeNull();
  expect(trimmedNote(el)).toBe("2 changes lost what was typed in a language that was removed.");
  setContentLanguages({ defaultLanguage: "en", languages: ["en", "es"] });
  await el.updateComplete;
  await pick(el, "Soup");
  // The typed English went with the language; the field shows what a send carries.
  expect(field(el, "wt-input", "description-en").value).toBe("Old soup");
  expect(field(el, "wt-input", "description-es").value).toBe("Served hot");
  expect(el.changes).toEqual([
    { target: soup, field: "description", value: { en: "Old soup", es: "Served hot" } },
  ]);
});

it("sends the stored text of a language switched off and back on that the person never changed", async () => {
  const document = lunch();
  document.offers["mi-soup"]!.description = { en: "Old soup", es: "Stale soup" };
  const api = stubApi({ getLiveMenu: vi.fn(async () => live(3, document)) });
  const el = await mount(api);
  await pick(el, "Soup");
  await type(el, "wt-input", "description-es", "Newly made soup");
  setContentLanguages({ defaultLanguage: "es", languages: ["es"] });
  await el.updateComplete;
  setContentLanguages({ defaultLanguage: "en", languages: ["en", "es"] });
  await el.updateComplete;
  expect(field(el, "wt-input", "description-en").value).toBe("Old soup");
  expect(droppedNote(el)).toBeNull();
  expect(trimmedNote(el)).toBeNull();
  await press(el, "review");
  expect(reviewLines(el)).toEqual(["Soup: Description · Spanish: Stale soup → Newly made soup"]);
  await press(el, "put-live");
  expect(api.patchLiveMenu).toHaveBeenCalledWith("menu-lunch", {
    baseVersionId: "v-3",
    changes: [
      { target: soup, field: "description", value: { en: "Old soup", es: "Newly made soup" } },
    ],
  });
});

it("sends the stored text, or a blank, in each language switched on while a change is staged, as its field shows", async () => {
  const document = lunch();
  document.offers["mi-soup"]!.description = {
    en: "Old soup",
    es: "Stale soup",
    fr: "Aged soup (fr)",
  };
  const api = stubApi({ getLiveMenu: vi.fn(async () => live(3, document)) });
  const el = await mount(api);
  await pick(el, "Soup");
  await type(el, "wt-input", "description-es", "Newly made soup");
  setContentLanguages({ defaultLanguage: "en", languages: ["en", "es", "fr", "it"] });
  await el.updateComplete;
  expect(field(el, "wt-input", "description-fr").value).toBe("Aged soup (fr)");
  expect(field(el, "wt-input", "description-it").value).toBe("");
  await press(el, "review");
  expect(reviewLines(el)).toEqual(["Soup: Description · Spanish: Stale soup → Newly made soup"]);
  await press(el, "put-live");
  expect(api.patchLiveMenu).toHaveBeenCalledWith("menu-lunch", {
    baseVersionId: "v-3",
    changes: [
      {
        target: soup,
        field: "description",
        value: { en: "Old soup", es: "Newly made soup", fr: "Aged soup (fr)", it: "" },
      },
    ],
  });
});

it("counts a change once however many times it loses wording to a switched-off language", async () => {
  const document = lunch();
  document.offers["mi-soup"]!.description = { en: "Old soup", es: "Stale soup" };
  const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, document)) }));
  await pick(el, "Soup");
  for (const english of ["Hot", "Warm"]) {
    await type(el, "wt-input", "description-en", english);
    await type(el, "wt-input", "description-es", "Served hot");
    setContentLanguages({ defaultLanguage: "es", languages: ["es"] });
    await el.updateComplete;
    setContentLanguages({ defaultLanguage: "en", languages: ["en", "es"] });
    await el.updateComplete;
  }
  expect(trimmedNote(el)).toBe("1 change lost what was typed in a language that was removed.");
});

/** Soup's description is "Old soup" in English throughout; version 3's Spanish is "Stale soup",
 * and a Reload reads version 4, whose Spanish is "Rival soup". */
async function reloadedOntoOtherSpanish() {
  const description = (es: string) => {
    const document = lunch();
    document.offers["mi-soup"]!.description = { en: "Old soup", es };
    return document;
  };
  const data = new LiveData();
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3, description("Stale soup")))
    .mockResolvedValue(live(4, description("Rival soup")));
  const api = stubApi({ liveData: data, getLiveMenu });
  const el = await mount(api);
  await pick(el, "Soup");
  await type(el, "wt-input", "description-en", "New soup");
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  return { api, el };
}

it("moves text the person left as it was onto the version a Reload reads, and sends only what they typed", async () => {
  const { api, el } = await reloadedOntoOtherSpanish();
  expect(field(el, "wt-input", "description-es").value).toBe("Rival soup");
  await press(el, "review");
  expect(reviewLines(el)).toEqual(["Soup: Description · English: Old soup → New soup"]);
  await press(el, "put-live");
  expect(api.patchLiveMenu).toHaveBeenCalledWith("menu-lunch", {
    baseVersionId: "v-4",
    changes: [{ target: soup, field: "description", value: { en: "New soup", es: "Rival soup" } }],
  });
});

it("says nothing was lost when a language the person never typed in is removed after a Reload", async () => {
  const { el } = await reloadedOntoOtherSpanish();
  setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
  await el.updateComplete;
  expect(el.changes).toEqual([{ target: soup, field: "description", value: { en: "New soup" } }]);
  expect(trimmedNote(el)).toBeNull();
  expect(droppedNote(el)).toBeNull();
});

/** As `reloadedOntoOtherSpanish`, but the English typed before the Reload fails its own check, so
 * nothing is staged until the English is put right after it. */
async function fixedAfterReloadOntoOtherSpanish() {
  const description = (es: string) => {
    const document = lunch();
    document.offers["mi-soup"]!.description = { en: "Old soup", es };
    return document;
  };
  const data = new LiveData();
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3, description("Stale soup")))
    .mockResolvedValue(live(4, description("Rival soup")));
  const api = stubApi({ liveData: data, getLiveMenu });
  const el = await mount(api);
  await pick(el, "Soup");
  await type(el, "wt-input", "description-en", "x".repeat(5000));
  expect(el.changes).toEqual([]);
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  expect(field(el, "wt-input", "description-es").value).toBe("Rival soup");
  await type(el, "wt-input", "description-en", "New soup");
  return { api, el };
}

it("moves the untouched text of a field failing its own check onto the version a Reload reads", async () => {
  const { api, el } = await fixedAfterReloadOntoOtherSpanish();
  expect(field(el, "wt-input", "description-es").value).toBe("Rival soup");
  await press(el, "review");
  expect(reviewLines(el)).toEqual(["Soup: Description · English: Old soup → New soup"]);
  await press(el, "put-live");
  expect(api.patchLiveMenu).toHaveBeenCalledWith("menu-lunch", {
    baseVersionId: "v-4",
    changes: [{ target: soup, field: "description", value: { en: "New soup", es: "Rival soup" } }],
  });
});

it("says nothing was lost when a language left untouched in a field failing its own check is removed after a Reload", async () => {
  const { el } = await fixedAfterReloadOntoOtherSpanish();
  setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
  await el.updateComplete;
  expect(el.changes).toEqual([{ target: soup, field: "description", value: { en: "New soup" } }]);
  expect(trimmedNote(el)).toBeNull();
  expect(droppedNote(el)).toBeNull();
});

it("counts text typed in a language removed while its field fails its own check", async () => {
  const document = lunch();
  document.offers["mi-soup"]!.description = { en: "Old soup", es: "Stale soup" };
  const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, document)) }));
  await pick(el, "Soup");
  await type(el, "wt-input", "description-es", "Own soup");
  await type(el, "wt-input", "description-en", "x".repeat(5000));
  expect(el.changes).toEqual([]);
  setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
  await el.updateComplete;
  expect(trimmedNote(el)).toBe("1 change lost what was typed in a language that was removed.");
  setContentLanguages({ defaultLanguage: "en", languages: ["en", "es"] });
  await el.updateComplete;
  expect(field(el, "wt-input", "description-es").value).toBe("Stale soup");
  await type(el, "wt-input", "description-en", "New soup");
  expect(el.changes).toEqual([
    { target: soup, field: "description", value: { en: "New soup", es: "Stale soup" } },
  ]);
});

it("keeps and stages the valid text of a field whose failing language is removed, counting only the removed text", async () => {
  const document = lunch();
  document.offers["mi-soup"]!.description = { en: "Old soup", es: "Stale soup" };
  const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, document)) }));
  await pick(el, "Soup");
  await type(el, "wt-input", "description-en", "Hot soup");
  await type(el, "wt-input", "description-es", "x".repeat(5000));
  await press(el, "review");
  expect(field(el, "wt-input", "description-es").error).not.toBe("");
  expect(el.changes).toEqual([]);
  setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
  await el.updateComplete;
  expect(field(el, "wt-input", "description-en").value).toBe("Hot soup");
  expect(field(el, "wt-input", "description-en").error).toBe("");
  expect(el.changes).toEqual([{ target: soup, field: "description", value: { en: "Hot soup" } }]);
  expect(droppedNote(el)).toBeNull();
  expect(trimmedNote(el)).toBe("1 change lost what was typed in a language that was removed.");
  expect(refusalsIn(el)).toBe("");
  expect(footerButton(el, "review")!.disabled).toBe(false);
});

it("keeps marking a field whose failing language is removed while another of its languages still fails", async () => {
  const document = lunch();
  document.offers["mi-soup"]!.description = { en: "Old soup", es: "Stale soup", fr: "Soup (fr)" };
  setContentLanguages({ defaultLanguage: "en", languages: ["en", "es", "fr"] });
  const el = await mount(stubApi({ getLiveMenu: vi.fn(async () => live(3, document)) }));
  await pick(el, "Soup");
  await type(el, "wt-input", "description-es", "x".repeat(5000));
  await type(el, "wt-input", "description-fr", "y".repeat(5000));
  await press(el, "review");
  expect(field(el, "wt-input", "description-es").error).not.toBe("");
  setContentLanguages({ defaultLanguage: "en", languages: ["en", "fr"] });
  await el.updateComplete;
  expect(field(el, "wt-input", "description-fr").value).toBe("y".repeat(5000));
  expect(field(el, "wt-input", "description-fr").error).not.toBe("");
  expect(el.changes).toEqual([]);
  expect(droppedNote(el)).toBeNull();
  expect(refusalsIn(el)).toBe("Invalid fields in Soup.");
});

it("judges a field whose failing language was removed against the version shown when it is next edited", async () => {
  const drinksNamed = (es: string) => {
    const document = lunch();
    const drinks = document.root.members[1] as Extract<
      MenuDocument["root"]["members"][number],
      { kind: "section" }
    >;
    drinks.names = { en: "Bar", es };
    delete drinks.fixed;
    return document;
  };
  const data = new LiveData();
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3, drinksNamed("Soft drinks")))
    .mockResolvedValueOnce(live(4, drinksNamed("Glasses")))
    .mockResolvedValue(live(5, drinksNamed("Cool drinks")));
  const el = await mount(stubApi({ liveData: data, getLiveMenu }));
  await pick(el, "Drinks");
  await type(el, "wt-input", "names-es", "x".repeat(5000));
  setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
  await el.updateComplete;
  expect(trimmedNote(el)).toBe("1 change lost what was typed in a language that was removed.");
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await vi.waitFor(() => expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu"));
  setContentLanguages({ defaultLanguage: "en", languages: ["en", "es"] });
  await el.updateComplete;
  await type(el, "wt-input", "names-en", "Refreshments");
  expect(el.changes).toEqual([
    {
      target: { kind: "section", sectionId: "sec-drinks" },
      field: "names",
      value: { en: "Refreshments", es: "Glasses" },
    },
  ]);
  // The Spanish was left as version 4 has it, so it follows the version a Reload reads.
  data.invalidate([{ type: "menu_versions", id: "v-5" }]);
  await vi.waitFor(() => expect(bottomMessage(el)).toContain(newerNotice(5)));
  await press(el, "reload");
  expect(modal(el).heading).toBe("Patch version 5 of Lunch Menu");
  expect(field(el, "wt-input", "names-es").value).toBe("Cool drinks");
  expect(el.changes).toEqual([
    {
      target: { kind: "section", sectionId: "sec-drinks" },
      field: "names",
      value: { en: "Refreshments", es: "Cool drinks" },
    },
  ]);
});

it("Reload takes menu and languages together, applying neither after a language failure", async () => {
  const getLiveMenu = vi.fn().mockResolvedValueOnce(live()).mockResolvedValue(live(4));
  const getContentLanguages = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ defaultLanguage: "es", languages: ["es"] });
  const el = await mount(
    stubApi({
      getLiveMenu,
      getContentLanguages,
      patchLiveMenu: vi
        .fn()
        .mockRejectedValue(refusal("menu_patch.invalid", { change: 0, field: "target" })),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await type(el, "wt-input", "customer-name-en", "Fresh soup");
  await press(el, "review");
  await press(el, "put-live");
  await press(el, "reload");
  expect(getContentLanguages).toHaveBeenCalledTimes(1);
  expect(modal(el).heading).toBe("Patch version 3 of Lunch Menu");
  expect(currentContentLanguages().languages).toEqual(["en", "es"]);
  expect(el.changes).toHaveLength(2);
  expect(reloadMessage(el)).toBe(t("menus.structure_error"));
  await press(el, "reload");
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
  expect(currentContentLanguages().languages).toEqual(["es"]);
  expect(el.changes).toEqual([{ target: soup, field: "price", value: "4.00" }]);
  expect(trimmedNote(el)).toBe("1 change lost what was typed in a language that was removed.");
});

it("reports losses per event, retaining the notice through automatic zero-loss updates", async () => {
  const data = new LiveData();
  const next = lunch();
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live())
    .mockImplementation(async () => live(4, next));
  const el = await mount(stubApi({ liveData: data, getLiveMenu }));
  await pick(el, "Bread");
  await type(el, "wt-input", "name", "Toast");
  (next.offers["mi-soup"]!.offeredModifiers[0] as { items: unknown[] }).items = [];
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  expect(droppedNote(el)).toBe("1 change no longer fits the live version and was dropped.");
  await pick(el, "Toppings");
  await type(el, "wt-input", "name", "Add-ons");
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  next.offers["mi-soup"]!.offeredModifiers = [];
  next.offers["mi-soup"]!.unitPrice = "4.00";
  getLiveMenu.mockResolvedValue(live(5, next));
  data.invalidate([{ type: "menu_versions", id: "v-5" }]);
  await vi.waitFor(() => expect(bottomMessage(el)).toContain(newerNotice(5)));
  await press(el, "reload");
  expect(droppedNote(el)).toBe("1 change no longer fits the live version and was dropped.");
  expect(el.changes).toEqual([]);
  getLiveMenu.mockResolvedValue(live(6, next));
  data.invalidate([{ type: "menu_versions", id: "v-6" }]);
  await vi.waitFor(() => expect(modal(el).heading).toBe("Patch version 6 of Lunch Menu"));
  expect(droppedNote(el)).toBe("1 change no longer fits the live version and was dropped.");
  setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
  await flush(el);
  expect(droppedNote(el)).toBe("1 change no longer fits the live version and was dropped.");
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "5");
  getLiveMenu.mockResolvedValue(live(7, next));
  data.invalidate([{ type: "menu_versions", id: "v-7" }]);
  await vi.waitFor(() => expect(bottomMessage(el)).toContain(newerNotice(7)));
  await press(el, "reload");
  expect(droppedNote(el)).toBeNull();
  expect(el.changes).toEqual([{ target: soup, field: "price", value: "5.00" }]);
});

it("keeps equal-live price spelling through language changes and Reload, until live really changes", async () => {
  const getLiveMenu = vi.fn(async () => live());
  const el = await mount(
    stubApi({
      getLiveMenu,
      patchLiveMenu: vi
        .fn()
        .mockRejectedValue(refusal("menu_patch.invalid", { change: 0, field: "target" })),
    }),
  );
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "3");
  setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
  await flush(el);
  expect(field(el, "wt-price-input", "price").value).toBe("3");
  expect(footerButton(el, "review")!.disabled).toBe(true);
  await pick(el, "Salad");
  await type(el, "wt-input", "name", "Green salad");
  await press(el, "review");
  await press(el, "put-live");
  await press(el, "reload");
  await pick(el, "Soup");
  expect(field(el, "wt-price-input", "price").value).toBe("3");
  const newer = lunch();
  newer.offers["mi-soup"]!.unitPrice = "3.50";
  getLiveMenu.mockResolvedValue(live(4, newer));
  await press(el, "review");
  await press(el, "put-live");
  await press(el, "reload");
  await pick(el, "Soup");
  expect(field(el, "wt-price-input", "price").value).toBe("3.50");
});

it("puts a real switched-off-language refusal at the bottom rather than blaming filled Spanish", async () => {
  setContentLanguages({ defaultLanguage: "es", languages: ["es", "en"] });
  const document = lunch();
  document.offers["mi-soup"]!.customerName = { es: "Soup", en: "Soup" };
  const api = stubApi({
    getLiveMenu: vi.fn(async () => live(3, document)),
    patchLiveMenu: vi.fn(async (_menuId, { changes }) => {
      applyMenuPatch(document, changes, { defaultLanguage: "es", languages: ["es"] });
      return patched;
    }),
  });
  const el = await mount(api);
  await pick(el, "Soup");
  await type(el, "wt-input", "customer-name-es", "Daily soup");
  await type(el, "wt-input", "customer-name-en", "Fresh soup");
  await press(el, "review");
  await press(el, "put-live");
  expect(footerButton(el, "keep-editing")).not.toBeNull();
  await press(el, "keep-editing");
  expect(field(el, "wt-input", "customer-name-es").error).toBe("");
  expect(field(el, "wt-input", "customer-name-en").error).toBe("");
  expect(bottomMessage(el)).toContain("no longer fits");
  expect(footerButton(el, "reload")).not.toBeNull();
  setContentLanguages({ defaultLanguage: "es", languages: ["es"] });
  await flush(el);
  expect(bottomMessage(el)).toContain("no longer fits");
  await type(el, "wt-input", "customer-name-es", "Soup");
  expect(refusalsIn(el)).toBe("");
});

it("retires a server refusal when a newer folder locks its language, keeping the other edit", async () => {
  const data = new LiveData();
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live())
    .mockResolvedValue(live(4, startersFixedInEnglish()));
  const el = await mount(
    stubApi({
      liveData: data,
      getLiveMenu,
      patchLiveMenu: vi.fn().mockRejectedValue(
        refusal("menu_patch.invalid", {
          change: 0,
          field: "names",
          reason: "content.translation_required",
        }),
      ),
    }),
  );
  await pick(el, "Starters");
  await type(el, "wt-input", "names-en", "Openers");
  await type(el, "wt-input", "names-es", "First dishes");
  await press(el, "review");
  await press(el, "put-live");
  expect(field(el, "wt-input", "names-en").error).toBe(codeMessage("content.translation_required"));
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  expect(field(el, "wt-input", "names-en").disabled).toBe(true);
  expect(field(el, "wt-input", "names-en").error).toBe("");
  expect(node(el, "Starters").querySelector('[data-test="needs-correcting"]')).toBeNull();
  expect(refusalsIn(el)).toBe("");
  expect(el.changes).toHaveLength(1);
  expect(footerButton(el, "review")!.disabled).toBe(false);
});

const declarations = (el: MenuPatchDialog) =>
  form(el).querySelector<HTMLInputElement>('input[name="declarations"]')!;

const review = (el: MenuPatchDialog) =>
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="review-step"]')!;

const scheduled = (el: MenuPatchDialog) => [
  ...review(el).querySelectorAll<HTMLInputElement>('input[name="scheduled"]'),
];

/** Each scheduled row as its date, the items it names, and whether it is ticked. */
const scheduledRows = (el: MenuPatchDialog) =>
  scheduled(el).map((box) => {
    const words = box.closest("label")!;
    const part = (name: string) =>
      words.querySelector(`[data-test="${name}"]`)!.textContent!.trim();
    return [part("scheduled-date"), part("scheduled-items"), box.checked];
  });

async function declare(el: MenuPatchDialog, ...labels: string[]): Promise<void> {
  for (const label of labels) {
    await pick(el, label);
    await tick(el, declarations(el));
  }
}

async function reviewing(el: MenuPatchDialog, ...labels: string[]): Promise<void> {
  await declare(el, ...labels);
  await press(el, "review");
}

async function tick(el: MenuPatchDialog, box: HTMLInputElement): Promise<void> {
  await userEvent.click(page.elementLocator(box));
  await el.updateComplete;
}

const salad = { kind: "offer", menuItemId: "mi-salad" } as const;
const small = { kind: "variant", menuItemId: "mi-lemonade", variantId: "v-small" } as const;
const bread = { kind: "extra", listId: "l-toppings", productId: "p-bread" } as const;
const fromProduct = (target: MenuPatchTarget) => ({
  target,
  field: "declarations",
  value: "product",
});

/** A queued version that differs from the products, at the time `publications` gives `date`. */
const differing = (
  versionId: string,
  date: string,
  ...targets: [MenuPatchTarget, boolean][]
): PatchDraftAnswer["queued"][number] => ({
  versionId,
  activatesAt: `${date}T07:00:00.000Z`,
  local: {
    date,
    time: date === "2026-11-10" ? "09:30" : "08:00",
    offset: "+01:00",
    repeated: false,
  },
  targets: targets.map(([target, stillOld]) =>
    stillOld ? { target, stillOld } : { target, stillOld, replaces: [mustard(target)] },
  ),
});

const mustard = (target: MenuPatchTarget) => ({
  productId: { offer: "p-soup", variant: "v-small", extra: "p-bread" }[
    target.kind as "offer" | "variant" | "extra"
  ],
  name: "Mustard holder",
  values: { ...MILK, allergens: { mustard: {} } },
});

const twoDates = () =>
  publications({ date: "2026-11-03", time: "08:00" }, { date: "2026-11-10", time: "09:30" });

const scheduledApi = (
  queued: PatchDraftAnswer["queued"],
  overrides: Parameters<typeof stubApi>[0] = {},
) =>
  stubApi({
    getLiveMenu: vi.fn(async () => live(3, lunch(), queued)),
    getMenuPublications: vi.fn(async () => twoDates()),
    ...overrides,
  });

it.each([
  ["Soup", soup],
  ["Small", small],
  ["Bread", bread],
] as const)(
  "offers %s the product's current allergens and diets with one checkbox, staging and unstaging it",
  async (label, target) => {
    const el = await mount();
    await pick(el, label);
    const boxes = form(el).querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(boxes).toHaveLength(1);
    const box = declarations(el);
    expect(box.labels![0]!.textContent!.trim()).toBe(
      "Use the product's current allergens and diets",
    );
    expect(box.checked).toBe(false);
    await tick(el, box);
    expect(el.changes).toEqual([fromProduct(target)]);
    expect(changedDot(el, label)).not.toBeNull();
    expect(footerButton(el, "review")!.disabled).toBe(false);
    await pick(el, "Salad");
    expect(declarations(el).checked).toBe(false);
    await pick(el, label);
    expect(declarations(el).checked).toBe(true);
    await tick(el, declarations(el));
    expect(el.changes).toEqual([]);
    expect(changedDot(el, label)).toBeNull();
    expect(footerButton(el, "review")!.disabled).toBe(true);
  },
);

it("corrects a dish's variants through the dish's checkbox alone", async () => {
  const lemonade = { kind: "offer", menuItemId: "mi-lemonade" } as const;
  const el = await mount();
  await pick(el, "Small");
  await tick(el, declarations(el));
  expect(el.changes).toEqual([fromProduct(small)]);
  await pick(el, "Lemonade");
  expect(declarations(el).labels![0]!.textContent!.trim()).toBe(
    "Use the product's current allergens and diets, variants included",
  );
  await tick(el, declarations(el));
  expect(el.changes).toEqual([fromProduct(lemonade)]);
  await pick(el, "Small");
  expect(changedDot(el, "Small")).toBeNull();
  expect(declarations(el).checked).toBe(true);
  expect(declarations(el).disabled).toBe(true);
  const why = el.shadowRoot!.getElementById(declarations(el).getAttribute("aria-describedby")!)!;
  expect(why.textContent!.trim()).toBe("Corrected with the dish.");
  setLocale("es");
  await el.updateComplete;
  expect(why.textContent!.trim()).toBe("Se corrige junto con el plato.");
  await pick(el, "Lemonade");
  expect(declarations(el).labels![0]!.textContent!.trim()).toBe(
    "Usar los alérgenos y dietas actuales del producto, también en sus variantes",
  );
  await tick(el, declarations(el));
  expect(el.changes).toEqual([]);
  await pick(el, "Small");
  expect(declarations(el).checked).toBe(false);
  expect(declarations(el).disabled).toBe(false);
});

it("offers no allergens checkbox for a section or a list", async () => {
  const el = await mount();
  for (const label of ["Drinks", "Toppings"]) {
    await pick(el, label);
    expect(form(el).querySelector('input[type="checkbox"]')).toBeNull();
  }
});

it("words the checkbox in Spanish", async () => {
  setLocale("es");
  const el = await mount();
  await pick(el, "Soup");
  expect(declarations(el).labels![0]!.textContent!.trim()).toBe(
    "Usar los alérgenos y dietas actuales del producto",
  );
});

it("lists on the review step, and nowhere else, each scheduled version that differs for a ticked item", async () => {
  const el = await mount(
    scheduledApi([
      differing("v-q0", "2026-11-03", [soup, true], [salad, true]),
      differing("v-q1", "2026-11-10", [salad, true], [bread, true]),
    ]),
  );
  await declare(el, "Soup", "Salad");
  expect(el.shadowRoot!.querySelector('input[name="scheduled"], fieldset')).toBeNull();
  await press(el, "review");
  expect(review(el).querySelectorAll("fieldset")).toHaveLength(1);
  const legend = () => review(el).querySelector("fieldset legend")!.textContent!.trim();
  expect(legend()).toBe("Correct these scheduled versions too");
  expect(scheduledRows(el)).toEqual([
    ["3 Nov 2026, 08:00", "Soup and Salad", true],
    ["10 Nov 2026, 09:30", "Salad", true],
  ]);
  setLocale("es");
  await el.updateComplete;
  expect(legend()).toBe("Corregir también estas versiones programadas");
  expect(scheduledRows(el).map(([date, items]) => [date, items])).toEqual([
    ["3 nov 2026, 08:00", "Soup y Salad"],
    ["10 nov 2026, 09:30", "Salad"],
  ]);
});

it("lists nothing on the review step when no scheduled version differs for a ticked item", async () => {
  const el = await mount(scheduledApi([differing("v-q0", "2026-11-03", [bread, true])]));
  await reviewing(el, "Soup");
  expect(review(el).querySelector("fieldset")).toBeNull();
  await press(el, "keep-editing");
  await reviewing(el, "Bread");
  expect(scheduledRows(el)).toEqual([["3 Nov 2026, 08:00", "Toppings › Bread", true]]);
});

it("ticks a scheduled version only when it holds the old value for every ticked item", async () => {
  const api = scheduledApi([
    differing("v-q0", "2026-11-03", [soup, true], [salad, false]),
    differing("v-q1", "2026-11-10", [soup, true], [salad, true]),
  ]);
  const el = await mount(api);
  await reviewing(el, "Soup");
  expect(scheduledRows(el).map(([, , ticked]) => ticked)).toEqual([true, true]);
  await press(el, "keep-editing");
  await reviewing(el, "Salad");
  expect(scheduledRows(el).map(([, , ticked]) => ticked)).toEqual([false, true]);
  await press(el, "put-live");
  expect(api.patchLiveMenu.mock.calls[0]![1]).toMatchObject({ queued: ["v-q1"] });
});

it("never carries a tick given for one item over another item's copy that differs on purpose", async () => {
  const el = await mount(
    scheduledApi([differing("v-q0", "2026-11-03", [soup, false], [salad, false])]),
  );
  await reviewing(el, "Soup");
  await tick(el, scheduled(el)[0]!);
  expect(scheduledRows(el)).toEqual([["3 Nov 2026, 08:00", "Soup", true]]);
  await press(el, "keep-editing");
  await press(el, "review");
  expect(scheduledRows(el)).toEqual([["3 Nov 2026, 08:00", "Soup", true]]);
  await press(el, "keep-editing");
  await reviewing(el, "Salad");
  expect(scheduledRows(el)).toEqual([["3 Nov 2026, 08:00", "Soup and Salad", false]]);
});

it("keeps a scheduled version the person unticked unticked when another item is ticked", async () => {
  const el = await mount(
    scheduledApi([differing("v-q0", "2026-11-03", [soup, true], [salad, true])]),
  );
  await reviewing(el, "Soup");
  await tick(el, scheduled(el)[0]!);
  await press(el, "keep-editing");
  await reviewing(el, "Salad");
  expect(scheduledRows(el)).toEqual([["3 Nov 2026, 08:00", "Soup and Salad", false]]);
});

it("lists the scheduled versions when the live one already has the product's values", async () => {
  const document = lunch();
  Object.assign(document.offers["mi-soup"]!, MILK);
  const api = scheduledApi([], {
    getLiveMenu: vi.fn(async () =>
      live(3, document, [differing("v-q0", "2026-11-03", [soup, false])]),
    ),
  });
  const el = await mount(api);
  await reviewing(el, "Soup");
  expect(reviewLines(el)).toEqual(["Soup: Allergens and diets: no change"]);
  expect(scheduledRows(el)).toEqual([["3 Nov 2026, 08:00", "Soup", false]]);
  await tick(el, scheduled(el)[0]!);
  await press(el, "put-live");
  expect(api.patchLiveMenu).toHaveBeenCalledWith("menu-lunch", {
    baseVersionId: "v-3",
    changes: [fromProduct(soup)],
    queued: ["v-q0"],
    reviewed: expect.any(String),
  });
});

const EGGS = { ...MILK, allergens: { eggs: {} } };
const withEggs = (number = 3, queued: PatchDraftAnswer["queued"] = []) =>
  live(number, lunch(), queued, { ...CURRENT, "p-soup": EGGS });
const soupToMilk = "Soup: Allergens Not yet reviewed → Milk";
const soupToEggs = "Soup: Allergens Not yet reviewed → Eggs";
const declarationsChanged = codeMessage("menu_patch.declarations_changed", "en");

/** A dialog on its review step with Soup's declarations staged, and a way to deliver the dialog's
 * next reads of the live menu. */
async function reviewingSoup(
  overrides: Parameters<typeof stubApi>[0] = {},
  first = live(),
): Promise<{
  el: MenuPatchDialog;
  api: ReturnType<typeof stubApi>;
  deliver: (answer: PatchDraftAnswer) => Promise<void>;
}> {
  const data = new LiveData();
  const getLiveMenu = vi.fn(async () => first);
  const api = scheduledApi([], { liveData: data, getLiveMenu, ...overrides });
  const el = await mount(api);
  await reviewing(el, "Soup");
  const deliver = async (answer: PatchDraftAnswer) => {
    const reads = getLiveMenu.mock.calls.length;
    getLiveMenu.mockResolvedValue(answer);
    data.invalidate([{ type: "products", id: "p-soup" }]);
    await vi.waitFor(() => expect(getLiveMenu.mock.calls.length).toBeGreaterThan(reads));
    await flush(el);
  };
  return { el, api, deliver };
}

it("keeps what is under review when the product's values change, until Reload brings the new ones to review", async () => {
  const { el, api, deliver } = await reviewingSoup();
  expect(reviewLines(el)).toEqual([soupToMilk]);
  expect(footerButton(el, "reload")).toBeNull();
  const late = withEggs(3, [differing("v-q0", "2026-11-03", [soup, true])]);
  await deliver(late);
  expect(bottomMessage(el)).toBe(declarationsChanged);
  expect(reviewLines(el)).toEqual([soupToMilk]);
  expect(scheduledRows(el)).toEqual([]);
  await press(el, "reload");
  expect(bottomMessage(el)).toBe("");
  expect(footerButton(el, "reload")).toBeNull();
  expect(el.changes).toEqual([fromProduct(soup)]);
  await press(el, "review");
  expect(reviewLines(el)).toEqual([soupToEggs]);
  expect(scheduledRows(el)).toEqual([["3 Nov 2026, 08:00", "Soup", true]]);
  await press(el, "put-live");
  expect(api.patchLiveMenu).toHaveBeenCalledWith("menu-lunch", {
    baseVersionId: "v-3",
    changes: [fromProduct(soup)],
    queued: ["v-q0"],
    reviewed: late.revision,
  });
});

it("says in Spanish that what is under review has changed", async () => {
  setLocale("es");
  const { el, deliver } = await reviewingSoup();
  await deliver(withEggs());
  expect(bottomMessage(el)).toBe(codeMessage("menu_patch.declarations_changed", "es"));
});

it("follows the product's values on the edit step, and while reviewing no allergens", async () => {
  const { el, deliver } = await reviewingSoup();
  await press(el, "keep-editing");
  await deliver(withEggs());
  expect(bottomMessage(el)).toBe("");
  await press(el, "review");
  expect(reviewLines(el)).toEqual([soupToEggs]);
  await press(el, "keep-editing");
  await tick(el, declarations(el));
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  await deliver(live());
  expect(bottomMessage(el)).toBe("");
  await press(el, "keep-editing");
  await reviewing(el, "Soup");
  expect(reviewLines(el)).toContain(soupToMilk);
});

it("takes an answer that changes nothing under review", async () => {
  const { el, deliver } = await reviewingSoup();
  await deliver(live());
  expect(bottomMessage(el)).toBe("");
  expect(footerButton(el, "reload")).toBeNull();
});

it("goes back to review the new values when the send is refused because they changed", async () => {
  const { el, api, deliver } = await reviewingSoup({
    patchLiveMenu: vi
      .fn()
      .mockRejectedValueOnce(refusal("menu_patch.declarations_changed", { menuId: "menu-lunch" }))
      .mockResolvedValue(patched),
  });
  await press(el, "put-live");
  expect(api.patchLiveMenu.mock.calls[0]![1]).toMatchObject({ reviewed: live().revision });
  expect(bottomMessage(el)).toBe(declarationsChanged);
  expect(reviewLines(el)).toEqual([soupToMilk]);
  await press(el, "keep-editing");
  // A read from before the change says nothing of it.
  await deliver(live());
  expect(bottomMessage(el)).toBe(declarationsChanged);
  await deliver(withEggs());
  expect(bottomMessage(el)).toBe("");
  await press(el, "review");
  expect(reviewLines(el)).toEqual([soupToEggs]);
  await press(el, "put-live");
  expect(api.patchLiveMenu.mock.calls[1]![1]).toMatchObject({ reviewed: withEggs().revision });
});

it("makes Reload, not Put live now, the review's action once the values changed, until Reload", async () => {
  const { el, api, deliver } = await reviewingSoup({
    patchLiveMenu: vi
      .fn()
      .mockRejectedValueOnce(refusal("menu_patch.declarations_changed", { menuId: "menu-lunch" }))
      .mockResolvedValue(patched),
  });
  const buttons = () =>
    ["put-live", "reload"].map((name) => {
      const button = footerButton(el, name);
      return button === null ? null : [button.variant, button.disabled];
    });
  expect(buttons()).toEqual([["primary", false], null]);
  footerButton(el, "put-live")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(bottomMessage(el)).toBe(declarationsChanged));
  // Focus is lost from a disabled button only once the page is drawn.
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
  expect(el.shadowRoot!.activeElement).toBe(footerButton(el, "reload"));
  const refused = [
    ["secondary", true],
    ["primary", false],
  ];
  expect(buttons()).toEqual(refused);
  await press(el, "put-live");
  await press(el, "keep-editing");
  expect(footerButton(el, "reload")!.variant).toBe("secondary");
  await press(el, "review");
  expect(bottomMessage(el)).toBe(declarationsChanged);
  expect(buttons()).toEqual(refused);
  await press(el, "put-live");
  expect(api.patchLiveMenu).toHaveBeenCalledTimes(1);
  await press(el, "reload");
  await press(el, "review");
  expect(buttons()).toEqual([["primary", false], null]);
  // A refusal raised by the values changing under the review, not by a send, is the same.
  footerButton(el, "keep-editing")!.focus();
  await deliver(withEggs());
  expect(buttons()).toEqual(refused);
  expect(el.shadowRoot!.activeElement).toBe(footerButton(el, "keep-editing"));
  await press(el, "reload");
  await press(el, "review");
  expect(buttons()).toEqual([["primary", false], null]);
  await press(el, "put-live");
  expect(api.patchLiveMenu).toHaveBeenCalledTimes(2);
  expect(api.patchLiveMenu.mock.calls[1]![1]).toMatchObject({ reviewed: withEggs().revision });
});

it.each([
  ["nothing", "menu_patch.unchanged", {}, declarationsChanged],
  ["a newer version", "menu_patch.base_changed", { liveNumber: 4 }, newerNotice(4)],
])(
  "keeps what was reviewed when new values arrive during a send refused for %s",
  async (_why, code, params, message) => {
    let refuse!: (error: Error) => void;
    const { el, deliver } = await reviewingSoup({
      patchLiveMenu: vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))),
    });
    await press(el, "put-live");
    await deliver(withEggs());
    expect(reviewLines(el)).toEqual([soupToMilk]);
    refuse(refusal(code, params));
    await flush(el);
    expect(reviewLines(el)).toEqual([soupToMilk]);
    expect(bottomMessage(el)).toBe(message);
    await press(el, "reload");
    await press(el, "review");
    expect(reviewLines(el)).toEqual([soupToEggs]);
  },
);

it("a Reload answered during a send that is then refused brings the new values to review", async () => {
  let refuse!: (error: Error) => void;
  let reread!: (answer: PatchDraftAnswer) => void;
  const { el, api } = await reviewingSoup({
    patchLiveMenu: vi
      .fn(() => new Promise((_resolve, reject) => (refuse = reject)))
      .mockRejectedValueOnce(refusal("menu_patch.invalid", { change: 0, field: "target" })),
  });
  await press(el, "put-live");
  expect(footerButton(el, "reload")).not.toBeNull();
  api.getLiveMenu.mockReturnValueOnce(new Promise((resolve) => (reread = resolve)));
  await press(el, "reload");
  await press(el, "put-live");
  reread(withEggs());
  await flush(el);
  refuse(refusal("menu_patch.declarations_changed", { menuId: "menu-lunch" }));
  await flush(el);
  expect(bottomMessage(el)).toBe("");
  await press(el, "review");
  expect(reviewLines(el)).toEqual([soupToEggs]);
});

it("says both that a newer version went live and that the values changed, until Reload", async () => {
  const { el, deliver } = await reviewingSoup();
  await deliver(withEggs());
  await deliver(withEggs(4));
  expect(bottomMessage(el)).toBe(`${declarationsChanged} ${newerNotice(4)}`);
  expect(reviewLines(el)).toEqual([soupToMilk]);
  await press(el, "reload");
  expect(bottomMessage(el)).toBe("");
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
});

it("forgets that the values changed once a newer version is followed", async () => {
  const { el, deliver } = await reviewingSoup();
  await deliver(withEggs());
  await press(el, "keep-editing");
  await tick(el, declarations(el));
  expect(el.changes).toEqual([]);
  await deliver(live(4));
  expect(modal(el).heading).toBe("Patch version 4 of Lunch Menu");
  expect(bottomMessage(el)).toBe("");
});

it("lists and sends the scheduled versions without the dates read beside them", async () => {
  const draft = live(3, lunch(), [differing("v-q0", "2026-11-03", [soup, true])]);
  const { el, api } = await reviewingSoup(
    { getMenuPublications: vi.fn(async () => publications()) },
    draft,
  );
  expect(scheduledRows(el)).toEqual([["3 Nov 2026, 08:00", "Soup", true]]);
  await press(el, "put-live");
  expect(api.patchLiveMenu.mock.calls[0]![1]).toMatchObject({ queued: ["v-q0"] });
});

/** The lines under each scheduled row. */
const scheduledLines = (el: MenuPatchDialog) =>
  scheduled(el).map((box) =>
    [...box.closest("label")!.querySelectorAll('[data-test="scheduled-line"]')].map((line) =>
      line.textContent!.trim(),
    ),
  );

it("shows what a scheduled version's correction replaces, unless it is the live version's old value", async () => {
  const lemonade = { kind: "offer", menuItemId: "mi-lemonade" } as const;
  const held = (productId: string, name: string, allergens: object) => ({
    productId,
    name,
    values: { ...MILK, allergens },
  });
  const lemonades = {
    ...differing("v-q1", "2026-11-10"),
    targets: [
      {
        target: lemonade,
        stillOld: false,
        replaces: [
          held("p-lemonade", "Lemonade", { mustard: {} }),
          held("v-small", "Small", { mustard: {} }),
          held("v-jug", "Jug", { milk: {} }),
        ],
      },
      { target: soup, stillOld: true },
    ],
  };
  const { el } = await reviewingSoup(
    {},
    live(3, lunch(), [differing("v-q0", "2026-11-03", [soup, false]), lemonades], {
      ...CURRENT,
      "v-jug": MILK,
    }),
  );
  expect(scheduledRows(el)).toEqual([
    ["3 Nov 2026, 08:00", "Soup", false],
    ["10 Nov 2026, 09:30", "Soup", true],
  ]);
  expect(scheduledLines(el)).toEqual([["Soup: Allergens Mustard → Milk"], []]);
  await press(el, "keep-editing");
  await reviewing(el, "Lemonade");
  expect(scheduledLines(el)).toEqual([
    ["Soup: Allergens Mustard → Milk"],
    [
      "Lemonade, variants included: Allergens Mustard → Milk",
      "Lemonade › Jug: Allergens and diets: no change",
    ],
  ]);
  setLocale("es");
  await el.updateComplete;
  expect(scheduledLines(el)[0]).toEqual(["Soup: Alérgenos Mostaza → Leche"]);
});

it("shows under a ticked row what its correction replaces at a variant the live version lacks", async () => {
  const lemonade = { kind: "offer", menuItemId: "mi-lemonade" } as const;
  const held = (productId: string, name: string) => ({
    productId,
    name,
    values: { ...MILK, allergens: { mustard: {} } },
  });
  const replaces = [held("p-lemonade", "Lemonade"), held("v-jug", "Jug")];
  const row = {
    ...differing("v-q0", "2026-11-03"),
    targets: [{ target: lemonade, stillOld: true, replaces }],
  };
  const el = await mount(
    stubApi({
      getLiveMenu: vi.fn(async () =>
        live(3, lunch(), [row], { ...CURRENT, "v-jug": { ...MILK, allergens: {} } }),
      ),
    }),
  );
  await reviewing(el, "Lemonade");
  expect(scheduledRows(el)).toEqual([["3 Nov 2026, 08:00", "Lemonade", true]]);
  expect(scheduledLines(el)).toEqual([
    [
      "Lemonade, variants included: Allergens Mustard → Milk",
      "Lemonade › Jug: Allergens Mustard → None",
    ],
  ]);
});

it("keeps the scheduled ticks fixed while the patch is being sent", async () => {
  const el = await mount(
    scheduledApi([differing("v-q0", "2026-11-03", [soup, true])], {
      patchLiveMenu: vi.fn(() => new Promise(() => undefined)),
    }),
  );
  await reviewing(el, "Soup");
  expect(scheduled(el)[0]!.disabled).toBe(false);
  await press(el, "put-live");
  expect(scheduled(el)[0]!.disabled).toBe(true);
});

it("reviews and sends only the scheduled versions left ticked", async () => {
  const api = scheduledApi([
    differing("v-q0", "2026-11-03", [soup, true]),
    differing("v-q1", "2026-11-10", [soup, true]),
  ]);
  const el = await mount(api);
  await reviewing(el, "Soup");
  await tick(el, scheduled(el)[1]!);
  expect(reviewLines(el)).toEqual(["Soup: Allergens Not yet reviewed → Milk"]);
  expect(reviewNotes(el)).toEqual([
    "The version going live on 3 Nov 2026, 08:00 also gets these allergens and diets, but no other change.",
    "The version going live on 10 Nov 2026, 09:30 does not include these changes.",
  ]);
  await press(el, "put-live");
  expect(api.patchLiveMenu).toHaveBeenCalledWith("menu-lunch", {
    baseVersionId: "v-3",
    changes: [fromProduct(soup)],
    queued: ["v-q0"],
    reviewed: expect.any(String),
  });
});

it("says nothing in the review of a scheduled version that already has the product's values, unless something else changes", async () => {
  const el = await mount(scheduledApi([differing("v-q0", "2026-11-03", [soup, true])]));
  await reviewing(el, "Soup");
  const corrected =
    "The version going live on 3 Nov 2026, 08:00 also gets these allergens and diets, but no other change.";
  const openOrders = "Lines already on open orders keep their old price.";
  expect(reviewNotes(el)).toEqual([corrected]);
  await press(el, "keep-editing");
  await type(el, "wt-price-input", "price", "4");
  await press(el, "review");
  expect(reviewNotes(el)).toEqual([
    openOrders,
    corrected,
    "The version going live on 10 Nov 2026, 09:30 does not include these changes.",
    "The next normal publish from the products puts the old values back, except allergens and diets, unless you fix the products too.",
  ]);
});

it("sends no scheduled version once the checkbox is unticked or every row is", async () => {
  const api = scheduledApi([differing("v-q0", "2026-11-03", [soup, true])], {
    patchLiveMenu: vi.fn(async () => {
      throw refusal("menu_patch.unchanged", { menuId: "menu-lunch" });
    }),
  });
  const el = await mount(api);
  await pick(el, "Soup");
  await type(el, "wt-price-input", "price", "4");
  await tick(el, declarations(el));
  await tick(el, declarations(el));
  await press(el, "review");
  await press(el, "put-live");
  const price = { target: soup, field: "price", value: "4.00" };
  expect(api.patchLiveMenu).toHaveBeenLastCalledWith("menu-lunch", {
    baseVersionId: "v-3",
    changes: [price],
  });
  await press(el, "keep-editing");
  await reviewing(el, "Soup");
  await tick(el, scheduled(el)[0]!);
  await press(el, "put-live");
  expect(api.patchLiveMenu).toHaveBeenLastCalledWith("menu-lunch", {
    baseVersionId: "v-3",
    changes: [price, fromProduct(soup)],
    reviewed: expect.any(String),
  });
  expect(bottomMessage(el)).toBe("These values are already live. Nothing was saved.");
});

it("lists a scheduled version that starts to differ while the same live version is being edited", async () => {
  const { el, deliver } = await reviewingSoup();
  expect(scheduledRows(el)).toEqual([]);
  await press(el, "keep-editing");
  await deliver(live(3, lunch(), [differing("v-q0", "2026-11-03", [soup, true])]));
  await press(el, "review");
  expect(scheduledRows(el)).toEqual([["3 Nov 2026, 08:00", "Soup", true]]);
});

it("keeps the change, but no choice, when reloaded onto a newer version that renumbered the scheduled one", async () => {
  const data = new LiveData();
  const getLiveMenu = vi
    .fn()
    .mockResolvedValueOnce(live(3, lunch(), [differing("v-q0", "2026-11-03", [soup, true])]))
    .mockResolvedValue(live(4, lunch(), [differing("v-q9", "2026-11-03", [soup, true])]));
  const api = scheduledApi([], { liveData: data, getLiveMenu });
  const el = await mount(api);
  await reviewing(el, "Soup");
  await tick(el, scheduled(el)[0]!);
  data.invalidate([{ type: "menu_versions", id: "v-4" }]);
  await reloadOnto(el, 4);
  expect(el.changes).toEqual([fromProduct(soup)]);
  await press(el, "review");
  expect(scheduledRows(el)).toEqual([["3 Nov 2026, 08:00", "Soup", true]]);
  await press(el, "put-live");
  expect(api.patchLiveMenu).toHaveBeenCalledWith("menu-lunch", {
    baseVersionId: "v-4",
    changes: [fromProduct(soup)],
    queued: ["v-q9"],
    reviewed: live(4, lunch(), [differing("v-q9", "2026-11-03", [soup, true])]).revision,
  });
});

it("never carries a tick to another version scheduled for the same time", async () => {
  const { el, api, deliver } = await reviewingSoup(
    {},
    live(3, lunch(), [differing("v-q0", "2026-11-03", [soup, false])]),
  );
  await tick(el, scheduled(el)[0]!);
  await press(el, "keep-editing");
  await deliver(live(3, lunch(), [differing("v-q9", "2026-11-03", [soup, false])]));
  await press(el, "review");
  expect(scheduledRows(el)).toEqual([["3 Nov 2026, 08:00", "Soup", false]]);
  await press(el, "put-live");
  expect(api.patchLiveMenu.mock.calls[0]![1]).not.toHaveProperty("queued");
});

it("forgets the scheduled choices when the dialog opens again", async () => {
  const el = await mount(scheduledApi([differing("v-q0", "2026-11-03", [soup, true])]));
  await reviewing(el, "Soup");
  await tick(el, scheduled(el)[0]!);
  el.open = false;
  await flush(el);
  el.open = true;
  await flush(el);
  await pick(el, "Soup");
  expect(declarations(el).checked).toBe(false);
  await reviewing(el, "Soup");
  expect(scheduledRows(el)).toEqual([["3 Nov 2026, 08:00", "Soup", true]]);
});

it("forgets the scheduled choices when its changes are discarded", async () => {
  const coordinator = createLeaveCoordinator(async () => "discard", window);
  const answer = (event: Event) =>
    (event as CustomEvent<{ accept(value: typeof coordinator): void }>).detail.accept(coordinator);
  document.body.addEventListener("wt-leave-coordinator", answer);
  try {
    const el = await mount(scheduledApi([differing("v-q0", "2026-11-03", [soup, true])]));
    await reviewing(el, "Soup");
    await tick(el, scheduled(el)[0]!);
    await coordinator.request({ scopes: "all", reason: "cancel", proceed() {} });
    await el.updateComplete;
    expect(declarations(el).checked).toBe(false);
    await reviewing(el, "Soup");
    expect(scheduledRows(el)).toEqual([["3 Nov 2026, 08:00", "Soup", true]]);
  } finally {
    document.body.removeEventListener("wt-leave-coordinator", answer);
    coordinator.dispose();
  }
});

it("puts a refused allergens change back under its checkbox, until it is unticked", async () => {
  const el = await mount(
    stubApi({
      patchLiveMenu: vi.fn(async () => {
        throw refusal("menu_patch.invalid", { change: 0, field: "declarations" });
      }),
    }),
  );
  await pick(el, "Soup");
  await tick(el, declarations(el));
  await press(el, "review");
  await press(el, "put-live");
  const box = declarations(el);
  expect(box.checked).toBe(true);
  expect(box.getAttribute("aria-invalid")).toBe("true");
  const message = el.shadowRoot!.getElementById(box.getAttribute("aria-describedby")!)!;
  expect(message.textContent!.trim()).toBe("Check this value.");
  expect(getComputedStyle(message).overflowWrap).toBe("anywhere");
  expect(el.shadowRoot!.activeElement).toBe(box);
  expect(bottomMessage(el)).toBe("Invalid fields in Soup.");
  await tick(el, box);
  expect(declarations(el).getAttribute("aria-invalid")).toBe("false");
  expect(el.shadowRoot!.getElementById("declarations-note")).toBeNull();
  expect(bottomMessage(el)).toBe("");
});

it.each([
  ["an ordinary name", "Soup"],
  ["one long word", "Soup".repeat(20)],
])(
  "shows the checkbox inside the form, and the scheduled rows inside the review, at 390 px in Spanish with %s",
  async (_what, name) => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(390, 844);
    try {
      setLocale("es");
      const el = await mount(
        scheduledApi([], {
          getLiveMenu: vi.fn(async () =>
            live(3, lunch(name), [
              differing("v-q0", "2026-11-03", [soup, true], [salad, true]),
              differing("v-q1", "2026-11-10", [soup, false]),
            ]),
          ),
        }),
      );
      const fits = (inside: Element, boxes: HTMLInputElement[]) => {
        const right = inside.getBoundingClientRect().right + 0.5;
        for (const label of boxes.map((box) => box.closest("label")!)) {
          const box = label.getBoundingClientRect();
          expect(box.right).toBeLessThanOrEqual(right);
          expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
          expect(box.height).toBeGreaterThanOrEqual(44);
        }
      };
      await declare(el, name, "Salad");
      fits(form(el), [declarations(el)]);
      await press(el, "review");
      expect(scheduledLines(el).map((lines) => lines.length)).toEqual([0, 1]);
      fits(review(el), scheduled(el));
    } finally {
      await page.viewport(before.width, before.height);
    }
  },
);
