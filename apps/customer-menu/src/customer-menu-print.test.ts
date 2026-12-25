import {
  ALLERGEN_CODES,
  DEFAULT_CUSTOMER_MENU_PRINT,
  type GuestMember,
  type PublicGuestMenu,
} from "@waitron/shared";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import { afterEach, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { renderPrintMenu } from "./customer-menu-print.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    printMenuPdf: (html: string) => Promise<string[]>;
  }
}

const frames: HTMLIFrameElement[] = [];
afterEach(() => frames.splice(0).forEach((frame) => frame.remove()));

function printDocument() {
  const frame = document.createElement("iframe");
  document.body.append(frame);
  frames.push(frame);
  return frame.contentDocument!;
}

const pepper: Extract<GuestMember, { kind: "product" }> = {
  kind: "product",
  name: "Roast pepper",
  description: "",
  image: "pepper",
  price: { min: "5.00", max: "5.00" },
  unit: "",
  variants: [],
  modifiers: [],
  allergens: { gluten: { kinds: ["wheat"] }, milk: {} },
  dietary: ["vegetarian"],
};

it("puts the amount after a set-menu course on paper", async () => {
  const doc = printDocument();
  const choice = { name: "Soup", price: "0.00", unit: "", allergens: null, dietary: [] };
  const lunch = {
    kind: "set_menu" as const,
    name: "Lunch",
    price: "18.00",
    lines: [{ count: 2, courses: ["Starters"], choices: [choice] }],
  };
  await renderPrintMenu(doc, {
    menu: { name: "Day", language: "en", languages: ["en"], members: [lunch] },
    menuId: "day",
    defaults: WAITRON_DEFAULTS,
    defaultLanguage: "en",
    preferences: DEFAULT_CUSTOMER_MENU_PRINT,
  });
  expect(doc.querySelector(".set-course")?.textContent).toBe("Starters\u00a0×\u00a02");
});

it("loads an uploaded face before measuring and paginates with fallback if the face fails", async () => {
  const fontUrl = new URL("./assets/menu-noto-sans.woff2", import.meta.url).href;
  const hash = "ab".repeat(32);
  const family = `Waitron-menu-${hash}`;
  const doc = printDocument();
  const menu: PublicGuestMenu = {
    name: "Lunch",
    language: "en",
    languages: ["en"],
    members: Array.from({ length: 45 }, (_, i) => ({
      ...pepper,
      image: null,
      name: `Pepper ${i + 1}`,
    })),
  };
  const options = {
    menu,
    menuId: "lunch",
    defaults: WAITRON_DEFAULTS,
    defaultLanguage: "en",
    preferences: { ...DEFAULT_CUSTOMER_MENU_PRINT, layout: "one-column" as const },
    appearance: { headingFontFile: { hash, name: "Menu Noto.woff2" } },
  };
  const pages = await renderPrintMenu(doc, { ...options, fontSource: () => fontUrl });
  expect([...doc.fonts].find((face) => face.family === family)?.status).toBe("loaded");
  expect(doc.defaultView!.getComputedStyle(doc.querySelector("h1")!).fontFamily).toContain(family);
  expect(pages).toBeGreaterThan(1);
  const fallback = await renderPrintMenu(doc, {
    ...options,
    fontSource: () => "data:font/woff2;base64,YmFk",
  });
  expect([...doc.fonts].find((face) => face.family === family)?.status).toBe("error");
  expect(fallback).toBeGreaterThan(1);
  expect(doc.querySelectorAll(".dish")).toHaveLength(45);
});

it("reads an uploaded face from the box's media library by default", async () => {
  const hash = "cd".repeat(32);
  const doc = printDocument();
  await renderPrintMenu(doc, {
    menu: { name: "Lunch", language: "en", languages: ["en"], members: [pepper] },
    menuId: "lunch",
    defaults: WAITRON_DEFAULTS,
    defaultLanguage: "en",
    preferences: DEFAULT_CUSTOMER_MENU_PRINT,
    appearance: { headingFontFile: { hash, name: "Menu Noto.woff2" } },
  });
  expect(doc.querySelector("style")!.textContent).toContain(
    `url("/management-api/media/fonts/${hash}.woff2")`,
  );
});

it("places every dish and its price on the same printed sheet, with the heading beside the first dish", async () => {
  const dishes: GuestMember[] = Array.from({ length: 24 }, (_, i) => ({
    kind: "product",
    name: `Dish ${i + 1}`,
    description: "Roasted peppers with breadcrumbs and fresh herbs.",
    image: null,
    allergens: { gluten: { kinds: ["wheat"] } },
    dietary: [],
    price: { min: "5.00", max: "5.00" },
    unit: "",
    variants: [],
    modifiers: [],
  }));
  const menu: PublicGuestMenu = {
    name: "Lunch",
    language: "en",
    languages: ["en"],
    members: [
      {
        kind: "section",
        name: "Starters",
        members: [
          { kind: "section", name: "Hot dishes", members: dishes.slice(0, 1) },
          ...dishes.slice(1),
        ],
      },
    ],
  };
  const doc = printDocument();
  const count = await renderPrintMenu(doc, {
    menuId: "lunch",
    menu,
    defaults: WAITRON_DEFAULTS,
    preferences: {
      ...DEFAULT_CUSTOMER_MENU_PRINT,
      paper: "a5",
      orientation: "landscape",
      allergens: "words",
    },
    defaultLanguage: "en",
  });
  const pages = [...doc.querySelectorAll(".sheet")];
  expect(count).toBe(pages.length);
  expect(pages.length).toBeGreaterThan(1);
  expect(pages[0]!.textContent).toContain("Starters");
  expect(pages[0]!.textContent).toContain("Dish 1");
  for (const page of pages.slice(1)) {
    expect(page.querySelector("h1")).toBeNull();
    expect(page.querySelector("h2")?.textContent).toBe("Starters (continued)");
  }
  const firstDish = doc.querySelector(".dish")!;
  const name = firstDish.querySelector("strong")!.parentElement!.getBoundingClientRect();
  const price = firstDish.querySelector(".price")!.getBoundingClientRect();
  expect(price.top).toBeGreaterThanOrEqual(name.bottom);
  expect(price.left + price.width / 2).toBeCloseTo(name.left + name.width / 2, 0);
  expect(
    [...pages[0]!.querySelectorAll("h2, h3")].map(
      (heading) => `${heading.tagName}: ${heading.textContent}`,
    ),
  ).toEqual(["H2: Starters", "H3: Hot dishes", "H2: Starters"]);
  expect([...doc.querySelectorAll(".dish strong")].map(({ textContent }) => textContent)).toEqual(
    dishes.map(({ name }) => name),
  );
  for (const dish of doc.querySelectorAll(".dish")) {
    expect(dish.textContent).toContain("€5.00");
    expect(dish.textContent).toMatch(/gluten.*wheat/i);
    const page = dish.closest(".sheet")!;
    expect(dish.getBoundingClientRect().bottom).toBeLessThan(page.getBoundingClientRect().bottom);
  }
  const printed = await commands.printMenuPdf(`<!doctype html>${doc.documentElement.outerHTML}`);
  expect(printed.map((text) => text.match(/Dish \d+/g))).toEqual(
    pages.map((page) =>
      [...page.querySelectorAll(".dish strong")].map(({ textContent }) => textContent),
    ),
  );
  expect(printed.map((text) => text.match(/€5\.00/g)?.length)).toEqual(
    pages.map((page) => page.querySelectorAll(".dish").length),
  );
  expect(printed[0]).toContain("Starters");
});

it.each([
  ["one-column", false],
  ["card", false],
  ["price-list", false],
  ["card", true],
  ["two-columns", true],
] as const)("paginates a set menu in %s (standalone: %s)", async (layout, standalone) => {
  const doc = printDocument();
  const options: Parameters<typeof renderPrintMenu>[1] = {
    menuId: "lunch",
    standaloneSet: standalone,
    menu: {
      name: standalone ? "Two courses" : "Lunch menus",
      language: "en",
      languages: ["en"],
      members: [
        ...(standalone
          ? []
          : [{ ...pepper, name: "Bread", image: null, allergens: null, dietary: [] }]),
        {
          kind: "set_menu",
          name: "Two courses",
          price: "18.00",
          lines: [
            {
              count: 1,
              courses: ["Starters"],
              choices: [{ name: "Soup", price: "0.00", unit: "", allergens: null, dietary: [] }],
            },
            {
              count: 1,
              courses: ["Mains"],
              choices: Array.from({ length: 30 }, (_, index) => ({
                name: `Fish ${index + 1}`,
                price: "3.00",
                unit: "",
                allergens: null,
                dietary: [],
              })),
            },
          ],
        },
      ],
    },
    defaults: WAITRON_DEFAULTS,
    appearance: { dishLines: true },
    preferences: {
      ...DEFAULT_CUSTOMER_MENU_PRINT,
      layout,
      paper: "a5",
      orientation: "landscape",
    },
    defaultLanguage: "en",
  };
  const count = await renderPrintMenu(doc, options);
  const pages = [...doc.querySelectorAll(".sheet")];
  expect(count).toBe(pages.length);
  expect(pages.length).toBeGreaterThan(1);
  expect(pages[0]!.textContent).toMatch(/Two courses\s+Starters\s+Soup/);
  if (standalone) {
    expect(pages[0]!.querySelector("h1")?.textContent).toBe("Two courses");
    for (const [index, page] of pages.entries()) {
      expect(page.textContent?.match(/Two courses/g)).toHaveLength(1);
      if (index > 0) {
        expect(page.textContent).toContain("Two courses (continued)");
        expect(page.querySelector(".set-course")?.textContent).toBe("Mains (continued)");
      }
    }
  } else expect(pages[0]!.textContent).toContain("Bread");
  expect(pages[0]!.textContent).not.toContain("€18.00");
  const firstMain = pages.find((page) => page.textContent!.includes("Mains"));
  expect(firstMain?.textContent).toMatch(/Mains\s+Fish 1\s*\+€3\.00/);
  expect(
    [...firstMain!.querySelectorAll(standalone ? "h2" : "h3")].map(
      (heading) => heading.textContent,
    ),
  ).toContain("Mains");
  for (const page of pages.slice(1)) {
    expect(page.textContent).toContain("Two courses (continued)");
  }
  const lastChoice = [...pages.at(-1)!.querySelectorAll(".set-choice")].at(-1)!;
  expect(lastChoice.textContent).toContain("Fish 30");
  const lastPage = pages.at(-1)!;
  expect(lastPage.textContent).toMatch(/Fish 30\s*\+€3\.00\s+€18\.00/);
  const css = (element: Element) => doc.defaultView!.getComputedStyle(element);
  const course = firstMain!.querySelector(".set-course")!;
  const title = pages[0]!.querySelector(standalone ? "h1" : "h2")!;
  const total = [...lastPage.querySelectorAll(".price")].find(
    ({ textContent }) => textContent === "€18.00",
  )!;
  expect(parseFloat(css(title).fontSize)).toBeGreaterThan(parseFloat(css(course).fontSize));
  expect(parseFloat(css(total).fontSize)).toBeGreaterThan(parseFloat(css(lastChoice).fontSize));
  if (layout === "price-list") expect(doc.querySelector(".price-labels")).toBeNull();
  if (layout === "card") {
    expect(parseFloat(css(pages[0]!).paddingInlineStart)).toBeGreaterThan(100);
    if (!standalone)
      expect(parseFloat(css(total).fontSize)).toBeGreaterThan(parseFloat(css(title).fontSize));
  }
  expect(doc.body.textContent).not.toContain("€0.00");

  if (standalone && layout === "two-columns") {
    const set = options.menu.members.find((member) => member.kind === "set_menu")!;
    const lines = set.lines.map((line) => ({ ...line, choices: line.choices.slice(0, 4) }));
    expect(
      await renderPrintMenu(doc, {
        ...options,
        menu: { ...options.menu, members: [{ ...set, lines }] },
      }),
    ).toBe(1);
    expect(
      [...doc.querySelectorAll(".column")].map(
        (column) => column.querySelector(".set-course")?.textContent,
      ),
    ).toEqual(["Starters", "Mains"]);
    expect(css(doc.querySelector(".set-choice")!).justifyContent).toBe("space-between");
  }
});

it.each([
  { courseLengths: [10, 8], icons: false, firstHeadings: ["Starters"], secondHeading: "Mains" },
  {
    courseLengths: [1, 11],
    icons: false,
    firstHeadings: ["Starters", "Mains"],
    secondHeading: "Mains (continued)",
  },
  {
    courseLengths: [7],
    icons: true,
    firstHeadings: ["Starters"],
    secondHeading: "Starters (continued)",
  },
])(
  "keeps choices on standalone Card sheets with $courseLengths choices",
  async ({ courseLengths, icons, firstHeadings, secondHeading }) => {
    const doc = printDocument();
    expect(
      await renderPrintMenu(doc, {
        menuId: "lunch",
        menu: {
          name: "Lunch",
          language: "en",
          languages: ["en"],
          members: [
            {
              kind: "set_menu",
              name: "Lunch",
              price: "18.00",
              lines: courseLengths.map((length, course) => ({
                count: 1,
                courses: [course === 0 ? "Starters" : "Mains"],
                choices: Array.from({ length }, (_, index) => ({
                  name: `Choice ${index + 1}`,
                  price: "0.00",
                  unit: "",
                  allergens: icons ? pepper.allergens : null,
                  dietary: [],
                })),
              })),
            },
          ],
        },
        defaults: WAITRON_DEFAULTS,
        standaloneSet: true,
        preferences: {
          ...DEFAULT_CUSTOMER_MENU_PRINT,
          layout: "card",
          paper: "a5",
          orientation: "landscape",
          allergens: icons ? "icons" : "words",
        },
        defaultLanguage: "en",
      }),
    ).toBe(2);
    const [first, second] = [...doc.querySelectorAll(".sheet")];
    expect(
      [...first!.querySelectorAll(".set-course")].map((heading) => heading.textContent),
    ).toEqual(firstHeadings);
    expect(first!.querySelectorAll(".set-choice").length).toBeGreaterThan(1);
    expect(second!.querySelector(".set-course")?.textContent).toBe(secondHeading);
    expect(second!.querySelectorAll(".set-choice").length).toBeGreaterThan(0);
    if (icons) expect(second!.querySelector("footer")?.textContent).toContain("Milk");
  },
);

it("starts a set menu on a fresh sheet when the whole menu fits there", async () => {
  const doc = printDocument();
  const dishes = Array.from({ length: 2 }, (_, index) => ({
    ...pepper,
    image: null,
    name: `Starter ${index + 1}`,
    description: "Roasted pepper with breadcrumbs and fresh herbs.",
  }));
  const count = await renderPrintMenu(doc, {
    menuId: "lunch",
    menu: {
      name: "Lunch",
      language: "en",
      languages: ["en"],
      members: [
        {
          kind: "section",
          name: "Lunch specials",
          members: [
            ...dishes,
            {
              kind: "set_menu",
              name: "Set lunch",
              price: "18.00",
              lines: [
                {
                  count: 1,
                  courses: ["Mains"],
                  choices: Array.from({ length: 7 }, (_, index) => ({
                    name: `Fish ${index + 1}`,
                    price: "0.00",
                    unit: "",
                    allergens: null,
                    dietary: [],
                  })),
                },
              ],
            },
          ],
        },
      ],
    },
    defaults: WAITRON_DEFAULTS,
    preferences: {
      ...DEFAULT_CUSTOMER_MENU_PRINT,
      paper: "a5",
      orientation: "landscape",
      allergens: "words",
    },
    defaultLanguage: "en",
  });
  expect(count).toBe(2);
  const [first, second] = doc.querySelectorAll(".sheet");
  expect(first!.textContent).toContain("Starter 2");
  expect(first!.textContent).not.toContain("Set lunch");
  expect(second!.querySelector(".continued")?.textContent).toBe("Lunch specials (continued)");
  expect(second!.querySelector(".set-title")!.textContent).toBe("Set lunch");
  expect(second!.querySelectorAll(".set-choice")).toHaveLength(7);
  expect(second!.querySelector(".set-total")!.textContent).toBe("€18.00");
});

it("prints price columns for selected variants and repeats only their dishes on later sheets", async () => {
  const choice = (
    name: string,
    price: string,
    allergens: typeof pepper.allergens = pepper.allergens,
  ) => ({
    name,
    price,
    allergens,
    dietary: pepper.dietary,
    unit: "",
  });
  const photo =
    "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='32'%20height='32'/%3E";
  const doc = printDocument();
  const count = await renderPrintMenu(doc, {
    menuId: "lunch",
    menu: {
      name: "Lunch",
      language: "en",
      languages: ["en"],
      members: [
        {
          kind: "section",
          printSectionId: "specials",
          name: "Specials",
          members: [
            {
              ...pepper,
              name: "Cider",
              description: "Dry cider from the orchard",
              variants: [choice("Carafe", "12.00")],
            },
          ],
        },
        {
          kind: "section",
          printSectionId: "wine",
          name: "Wine",
          members: [
            {
              ...pepper,
              name: "Rioja",
              description: "Dry red from Spain",
              image: null,
              variants: [
                choice("Glass", "5.00", { ...pepper.allergens, eggs: {} }),
                choice("Glass", "5.00", { ...pepper.allergens, fish: {} }),
                choice("Bottle", "22.00"),
                choice("", "8.00", { ...pepper.allergens, soybeans: {} }),
              ],
            },
            { ...pepper, name: "Olives", image: null },
            {
              ...pepper,
              name: "Verdejo",
              description: "Dry white with citrus",
              variants: [
                choice("Glass", "6.00"),
                choice("Flight", "18.00"),
                choice("Magnum", "38.00"),
                choice("", "7.00"),
              ],
            },
            {
              ...pepper,
              name: "Broth",
              image: null,
              variants: [choice("", "9.50")],
            },
            {
              ...pepper,
              name: "Sparkling cider",
              image: null,
              description: "Dry sparkling cider",
              variants: [choice("", "4.25"), choice("Carafe", "13.00")],
            },
          ],
        },
        {
          kind: "section",
          printSectionId: "excluded",
          name: "Hidden",
          members: [{ ...pepper, name: "Hidden cider", variants: [choice("Jug", "12.00")] }],
        },
      ],
    },
    defaults: WAITRON_DEFAULTS,
    appearance: { dishLines: true },
    defaultLanguage: "en",
    photoSource: () => photo,
    preferences: {
      ...DEFAULT_CUSTOMER_MENU_PRINT,
      layout: "price-list",
      paper: "a5",
      photos: "small",
      sections: ["wine", "specials", "excluded"],
      excludedSections: ["excluded"],
      pageBreakSections: ["specials"],
    },
  });
  const sheets = [...doc.querySelectorAll(".sheet")];
  expect(count).toBe(3);
  expect(
    sheets.map((sheet) =>
      [...sheet.querySelectorAll(".price-labels")]
        .filter((row) => row.getClientRects().length)
        .map((row) => [...row.children].slice(1).map((cell) => cell.textContent)),
    ),
  ).toEqual([[["Glass", "Bottle", "Flight"]], [["Magnum", "Carafe"]], [["Magnum", "Carafe"]]]);
  const dish = (sheet: number, name: string) =>
    [...sheets[sheet]!.querySelectorAll(".dish")].find(
      (row) => row.querySelector("strong")?.textContent === name,
    )!;
  const rioja = dish(0, "Rioja");
  const prices = rioja.querySelectorAll(".price-cell .price");
  expect([...prices].map((price) => price.textContent)).toEqual(["€5.00", "€5.00", "€22.00"]);
  expect(prices[0]!.parentElement!.querySelector("svg")?.getAttribute("aria-label")).toBe("Eggs");
  expect(prices[1]!.parentElement!.querySelector("svg")?.getAttribute("aria-label")).toBe("Fish");
  expect(rioja.textContent).toContain("€8.00");
  expect(rioja.querySelector(".price-cell:last-child")?.textContent?.trim()).toBe("–");
  const olives = dish(0, "Olives");
  expect(olives.textContent).toMatch(/Olives[\s\S]*€5\.00/);
  const ordinaryPrice = olives.querySelector(".price")!.getBoundingClientRect();
  const oliveName = olives.querySelector("strong")!.getBoundingClientRect();
  expect(Math.abs(ordinaryPrice.top - oliveName.top)).toBeLessThan(4);
  expect(ordinaryPrice.right).toBeCloseTo(olives.getBoundingClientRect().right, 0);
  expect(olives.compareDocumentPosition(rioja) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(rioja.querySelector(".price-cell .price")!.getBoundingClientRect().right).toBeCloseTo(
    dish(0, "Verdejo").querySelector(".price-cell .price")!.getBoundingClientRect().right,
    0,
  );
  const verdejo = dish(0, "Verdejo");
  const verdejoName = verdejo.querySelector("strong")!.getBoundingClientRect();
  const verdejoPrice = verdejo.querySelector(".price-cell .price")!.getBoundingClientRect();
  expect(verdejoName.left).toBeGreaterThan(
    verdejo.querySelector("img")!.getBoundingClientRect().right,
  );
  expect(Math.abs(verdejoName.top - verdejoPrice.top)).toBeLessThan(4);
  const css = doc.defaultView!.getComputedStyle(rioja);
  expect(css.borderBottomStyle).toBe("dotted");
  expect(olives.querySelectorAll(".price-cell")).toHaveLength(1);
  expect(dish(0, "Verdejo").getBoundingClientRect().left).toBeCloseTo(
    rioja.getBoundingClientRect().left,
  );
  expect(dish(0, "Verdejo").textContent).toContain("Dry white with citrus");
  expect(dish(0, "Verdejo").textContent).toContain("€7.00");
  expect(dish(0, "Verdejo").querySelector("img")?.naturalWidth).toBe(32);
  expect(dish(1, "Verdejo").textContent).not.toMatch(/Dry white with citrus|€7\.00/);
  expect(dish(1, "Verdejo").querySelector("img")).toBeNull();
  expect(dish(0, "Broth").textContent).toMatch(/Broth[\s\S]*€9\.50/);
  expect(dish(0, "Sparkling cider").textContent).toMatch(/Sparkling cider[\s\S]*€4\.25/);
  expect(dish(1, "Sparkling cider").textContent).toMatch(/Sparkling cider[\s\S]*€13\.00/);
  expect(dish(1, "Sparkling cider").textContent).not.toMatch(/Dry sparkling cider|€4\.25/);
  expect(sheets[1]!.textContent).toContain("Wine");
  expect(sheets[1]!.textContent).not.toContain("Glass");
  expect(doc.querySelectorAll("footer")).toHaveLength(1);
  const cider = dish(2, "Cider");
  expect(cider.textContent).toContain("Dry cider from the orchard");
  expect(cider.querySelector("img")?.naturalWidth).toBe(32);
  const key = sheets[2]!.querySelector("footer")!;
  expect(key.getBoundingClientRect().width).toBeCloseTo(cider.getBoundingClientRect().width);
  expect(key.textContent).toContain("Soybeans");
  const printed = await commands.printMenuPdf(`<!doctype html>${doc.documentElement.outerHTML}`);
  expect(
    printed.map((sheet) => sheet.match(/Rioja|Olives|Verdejo|Broth|Sparkling cider|Cider/g)),
  ).toEqual([
    ["Olives", "Broth", "Sparkling cider", "Rioja", "Verdejo"],
    ["Verdejo", "Sparkling cider"],
    ["Cider"],
  ]);
  expect(printed[2]).toContain("Allergen key");
});

it.each([false, true])(
  "separates a set menu from nearby dishes with Lines %s",
  async (dishLines) => {
    const doc = printDocument();
    const section = {
      kind: "section" as const,
      name: "Lunch",
      members: [
        { ...pepper, name: "First dish", image: null },
        {
          kind: "set_menu" as const,
          name: "Set lunch",
          price: "18.00",
          lines: [],
        },
        { ...pepper, name: "Second dish", image: null },
      ],
    };
    expect(
      await renderPrintMenu(doc, {
        menuId: "lunch",
        menu: { name: "Menu", language: "en", languages: ["en"], members: [section] },
        defaults: WAITRON_DEFAULTS,
        appearance: { dishLines },
        preferences: DEFAULT_CUSTOMER_MENU_PRINT,
        defaultLanguage: "en",
      }),
    ).toBe(1);

    const cardTitle = [...doc.querySelectorAll("h2, h3, h4")].find(
      ({ textContent }) => textContent === "Set lunch",
    )!;
    const heading = doc.querySelector("h2")!;
    const card = cardTitle.closest(".block")!;
    const [firstDish, secondDish] = doc.querySelectorAll(".dish");
    const border = (block: Element) =>
      doc.defaultView!.getComputedStyle(block, "::before").borderBlockStartStyle;
    expect(border(card)).toBe(dishLines ? "solid" : "none");
    expect(border(firstDish!.closest(".block")!)).toBe("none");
    const total = card.querySelector(".price")!.getBoundingClientRect();
    expect(secondDish!.getBoundingClientRect().top - total.bottom).toBeGreaterThan(36);
    const fontSize = (element: Element) =>
      parseFloat(doc.defaultView!.getComputedStyle(element).fontSize);
    expect(cardTitle.tagName).toBe("H3");
    expect(fontSize(cardTitle)).toBe(fontSize(heading));
  },
);

it("waits for real pictures and prints an allergen key on white paper", async () => {
  const doc = printDocument();
  const logoImage = `${"a".repeat(64)}.webp`;
  const picture =
    "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='32'%20height='32'/%3E";
  const missing = "data:image/png;base64,broken";
  const portion = { name: "Plate", price: "8.00", unit: "g", allergens: null, dietary: [] };
  const menu = {
    name: "Lunch",
    language: "en",
    languages: ["en"],
    members: [
      { ...pepper, description: "Roasted slowly with olive oil and sea salt." },
      { ...pepper, name: "Soup", image: "missing", variants: [portion] },
      { ...pepper, name: "Cheese", image: null, allergens: null, dietary: [] },
    ],
  };
  for (const photos of ["small", "large"] as const) {
    expect(
      await renderPrintMenu(doc, {
        menuId: "lunch",
        menu,
        defaults: WAITRON_DEFAULTS,
        defaultLanguage: "en",
        appearance: {
          logoImage,
          pageColor: "#24302c",
          textColor: "#f1f1f1",
          headingColor: "#181818",
        },
        preferences: { ...DEFAULT_CUSTOMER_MENU_PRINT, paper: "a4", photos, pageColor: "white" },
        photoSource: (file, use) =>
          (file === "pepper" && use === photos) || (file === logoImage && photos === "small")
            ? picture
            : missing,
      }),
    ).toBe(1);
    expect([...doc.images].map(({ naturalWidth }) => naturalWidth)).toEqual(
      photos === "small" ? [32, 32] : [32],
    );
    expect(doc.querySelector("footer")?.textContent).toMatch(
      /Allergen key[\s\S]*gluten[\s\S]*Milk/,
    );
    expect(doc.querySelector(".sheet")!.textContent).toContain("€8.00/g");
    const dish = doc.querySelector(".dish")!;
    const name = dish.querySelector("strong")!.parentElement!.getBoundingClientRect();
    const photo = dish.querySelector("img")!.getBoundingClientRect();
    const value = doc.createRange();
    value.selectNodeContents(dish.querySelector(".price")!);
    const price = value.getBoundingClientRect();
    const sheet = dish.closest(".sheet")!.getBoundingClientRect();
    const centre = sheet.left + sheet.width / 2;
    const title = doc.querySelector("h1")!.getBoundingClientRect();
    expect(title.left + title.width / 2).toBeCloseTo(centre, 0);
    expect(name.top - photo.bottom).toBeGreaterThan(0);
    expect(name.top - photo.bottom).toBeLessThan(16);
    expect(photo.left + photo.width / 2).toBeCloseTo(centre, 0);
    expect(name.left + name.width / 2).toBeCloseTo(centre, 0);
    expect(price.left + price.width / 2).toBeCloseTo(centre, 0);
    expect((photo.width * 25.4) / 96).toBeCloseTo(photos === "small" ? 30 : 60, 0);
    const description = dish.querySelector("p")!.getBoundingClientRect();
    expect(description.top - name.bottom).toBeLessThan(9);
    expect(doc.defaultView!.getComputedStyle(doc.querySelector(".sheet")!).backgroundColor).toBe(
      "rgb(255, 255, 255)",
    );
  }
});

it("prints the allergen symbols at least 3 mm tall in the dishes and key", async () => {
  const doc = printDocument();
  const allergens = Object.fromEntries(ALLERGEN_CODES.map((code) => [code, {}]));
  expect(
    await renderPrintMenu(doc, {
      menuId: "lunch",
      menu: {
        name: "Lunch",
        language: "en",
        languages: ["en"],
        members: [{ ...pepper, image: null, allergens }],
      },
      defaults: WAITRON_DEFAULTS,
      preferences: DEFAULT_CUSTOMER_MENU_PRINT,
      defaultLanguage: "en",
    }),
  ).toBe(1);
  for (const container of [".dish", "footer"]) {
    const paths = [...doc.querySelectorAll(`${container} svg path`)];
    expect(paths).toHaveLength(ALLERGEN_CODES.length);
    const short = paths.flatMap((path) => {
      const height = (path.getBoundingClientRect().height * 25.4) / 96;
      return height < 3 ? [path.parentElement!.getAttribute("aria-label")] : [];
    });
    expect(short).toEqual([]);
  }
});

it("shows distinct declarations and omits a price range when individual prices appear", async () => {
  const doc = printDocument();
  await renderPrintMenu(doc, {
    menuId: "lunch",
    menu: {
      name: "Lunch",
      language: "en",
      languages: ["en"],
      members: [
        {
          ...pepper,
          price: { min: "5.00", max: "8.00" },
          variants: [
            { ...pepper, name: "Small", price: "5.00", unit: "" },
            { ...pepper, name: "Large", price: "8.00", unit: "", allergens: { eggs: {} } },
          ],
        },
      ],
    },
    defaults: WAITRON_DEFAULTS,
    preferences: { ...DEFAULT_CUSTOMER_MENU_PRINT, allergens: "words" },
    defaultLanguage: "en",
  });
  const text = doc.querySelector(".dish")!.textContent!;
  expect(text.match(/Milk/g)).toHaveLength(1);
  expect(text.match(/Vegetarian/g)).toHaveLength(1);
  expect(text).toMatch(/Large[^€]*€8\.00[^A-Z]*Eggs/);
  expect(text.match(/€5\.00/g)).toHaveLength(1);
  expect(text.match(/€8\.00/g)).toHaveLength(1);
  const [small, large] = [...doc.querySelectorAll(".dish .price")].map((price) =>
    price.getBoundingClientRect(),
  );
  expect(large!.top).toBeCloseTo(small!.top, 0);
  expect(large!.left).toBeGreaterThan(small!.right);
  expect(text).toContain("·");
  const sheet = doc.querySelector(".sheet")!;
  const css = (element: Element) => doc.defaultView!.getComputedStyle(element);
  expect(css(sheet).backgroundColor).toBe("rgb(255, 255, 255)");
  expect(css(sheet.querySelector("h1")!).color).not.toBe(css(sheet.querySelector("strong")!).color);
});

it.each([false, true])(
  "refuses to clip an oversized dish on A5 (after a small dish %s)",
  async (afterSmall) => {
    const oversize = { ...pepper, description: "Roasted pepper. ".repeat(1000) };
    expect(
      await renderPrintMenu(printDocument(), {
        menuId: "lunch",
        menu: {
          name: "Lunch",
          language: "en",
          languages: ["en"],
          members: afterSmall ? [pepper, oversize] : [oversize],
        },
        defaults: WAITRON_DEFAULTS,
        defaultLanguage: "en",
        preferences: { ...DEFAULT_CUSTOMER_MENU_PRINT, paper: "a5", orientation: "landscape" },
      }),
    ).toBeNull();
  },
);

it("heads a directly included menu after Starters and starts loose dishes on a new sheet", async () => {
  const dish = (name: string) => ({ ...pepper, name });
  const doc = printDocument();
  const count = await renderPrintMenu(doc, {
    menu: {
      name: "Lunch",
      language: "en",
      languages: ["en"],
      members: [
        { kind: "section", printSectionId: "first", name: "Starters", members: [dish("Soup")] },
        {
          kind: "section",
          printSectionId: "loose",
          name: "Outside sections",
          members: [dish("Nuts")],
        },
        {
          kind: "section",
          printSectionId: "second",
          name: "Shared menu",
          members: [dish("Ice cream"), dish("Cake")],
        },
        { kind: "section", printSectionId: "third", name: "Drinks", members: [dish("Coffee")] },
      ],
    },
    menuId: "loose",
    defaults: WAITRON_DEFAULTS,
    defaultLanguage: "en",
    preferences: {
      ...DEFAULT_CUSTOMER_MENU_PRINT,
      sections: ["first", "second", "loose", "third"],
      excludedSections: ["third"],
      pageBreakSections: ["loose"],
    },
  });

  expect(count).toBe(2);
  expect(
    [...doc.querySelectorAll(".sheet")].map((sheet) =>
      [...sheet.querySelectorAll(".dish strong")].map((dish) => dish.textContent),
    ),
  ).toEqual([["Soup", "Ice cream", "Cake"], ["Nuts"]]);
  expect(
    [...doc.querySelectorAll(".sheet .block h2")].map((heading) => heading.textContent),
  ).toEqual(["Starters", "Shared menu"]);
});

const printSection = (id: string, name: string, names: string[]): GuestMember => ({
  kind: "section",
  name,
  printSectionId: id,
  members: names.map((name) => ({ ...pepper, name })),
});

function printWithAllergenKey(
  doc: Document,
  layout: "card" | "two-columns",
  members: GuestMember[],
) {
  return renderPrintMenu(doc, {
    menuId: "lunch",
    menu: { name: "Lunch", language: "en", languages: ["en"], members },
    defaults: WAITRON_DEFAULTS,
    appearance: { textFont: "noto-sans", headingFont: "noto-sans" },
    preferences: {
      ...DEFAULT_CUSTOMER_MENU_PRINT,
      allergens: "icons",
      layout,
      paper: "a5",
      orientation: layout === "card" ? "portrait" : "landscape",
    },
    defaultLanguage: "en",
  });
}

const allAllergens = Object.fromEntries(ALLERGEN_CODES.map((code) => [code, {}]));

function dishNames(container: Element) {
  return [...container.querySelectorAll(".dish strong")].map((name) => name.textContent);
}

it.each([
  { name: "moves the last dish with the key when they fit together", repeats: 23, mainMoves: true },
  {
    name: "leaves the last dish in place when it cannot fit with the key",
    repeats: 28,
    mainMoves: false,
  },
])("in a card, $name", async ({ repeats, mainMoves }) => {
  const doc = printDocument();
  const starter = { ...pepper, name: "Starter", image: null, allergens: null, dietary: [] };
  const main = {
    ...starter,
    name: "Main",
    description: "Roasted vegetables with olive oil and herbs. ".repeat(repeats),
    allergens: allAllergens,
    price: { min: "18.00", max: "18.00" },
  };
  expect(await printWithAllergenKey(doc, "card", [starter, main])).toBe(2);
  const [first, second] = doc.querySelectorAll(".sheet");
  expect(dishNames(first!)).toEqual(mainMoves ? ["Starter"] : ["Starter", "Main"]);
  expect(dishNames(second!)).toEqual(mainMoves ? ["Main"] : []);
  expect((mainMoves ? second : first)!.textContent).toContain("€18.00");
  expect(first!.querySelector("footer")).toBeNull();
  const key = second!.querySelector("footer")!;
  expect(key?.querySelector("h2")?.textContent).toBe("Allergen key");
  expect(key.querySelectorAll(".legend-row")).toHaveLength(ALLERGEN_CODES.length);
  expect(key.getBoundingClientRect().bottom).toBeLessThan(second!.getBoundingClientRect().bottom);
});

it.each([
  { name: "makes room for the key by rebalancing", dishCount: 4, separateKey: false },
  {
    name: "prints the key on its own sheet when both columns are full",
    dishCount: 6,
    separateKey: true,
  },
])("in two columns, $name", async ({ dishCount, separateKey }) => {
  const doc = printDocument();
  const dishes = Array.from({ length: dishCount }, (_, index) => ({
    ...pepper,
    image: null,
    name: `Dish ${index + 1}`,
    description:
      "Roasted vegetables with olive oil and herbs. Roasted vegetables with olive oil and herbs.",
    allergens: allAllergens,
    dietary: [],
  }));
  expect(await printWithAllergenKey(doc, "two-columns", dishes)).toBe(separateKey ? 2 : 1);
  const sheets = [...doc.querySelectorAll(".sheet")];
  const columns = [...sheets[0]!.querySelectorAll(".column")];
  const names = dishes.map(({ name }) => name);
  expect(columns.map(dishNames)).toEqual([
    names.slice(0, dishCount / 2),
    names.slice(dishCount / 2),
  ]);
  expect(sheets.map((sheet) => Boolean(sheet.querySelector("footer")))).toEqual(
    separateKey ? [false, true] : [true],
  );
  expect(doc.querySelectorAll("footer")).toHaveLength(1);
  const key = sheets.at(-1)!.querySelector("footer")!;
  expect(key.querySelectorAll(".legend-row")).toHaveLength(ALLERGEN_CODES.length);
  for (const dish of sheets[0]!.querySelectorAll(".dish")) {
    expect(dish.getBoundingClientRect().bottom).toBeLessThan(key.getBoundingClientRect().top);
  }
  expect(key.getBoundingClientRect().bottom).toBeLessThan(
    sheets.at(-1)!.getBoundingClientRect().bottom,
  );
  if (separateKey) {
    const printed = await commands.printMenuPdf(`<!doctype html>${doc.documentElement.outerHTML}`);
    expect(printed).toHaveLength(2);
    expect(printed[0]!.match(/Dish \d+/g)?.sort()).toEqual(names);
    expect(printed[0]).not.toContain("Allergen key");
    expect(printed[1]).toContain("Allergen key");
    expect(printed[1]).not.toMatch(/Dish \d+/);
  }
});

it("prints two columns in reading order and starts a new sheet before a marked row", async () => {
  const doc = printDocument();
  const count = await renderPrintMenu(doc, {
    menuId: "lunch",
    menu: {
      name: "Lunch",
      language: "en",
      languages: ["en"],
      members: [
        printSection("first", "Starters", ["Soup", "Toast"]),
        printSection("second", "Mains", ["Pasta", "Steak"]),
        printSection("last", "Desserts", ["Cake", "Pudding"]),
      ],
    },
    defaults: WAITRON_DEFAULTS,
    preferences: {
      ...DEFAULT_CUSTOMER_MENU_PRINT,
      layout: "two-columns",
      pageBreakSections: ["last"],
    },
    defaultLanguage: "en",
  });
  const sheets = [...doc.querySelectorAll(".sheet")];
  expect(count).toBe(2);
  const firstColumns = [...sheets[0]!.querySelectorAll(".column")];
  expect(
    firstColumns.map((column) =>
      [...column.querySelectorAll("strong")].map((dish) => dish.textContent),
    ),
  ).toEqual([
    ["Soup", "Toast"],
    ["Pasta", "Steak"],
  ]);
  const [left, right] = firstColumns.map((column) => column.getBoundingClientRect());
  expect(right!.left).toBeGreaterThan(left!.right);
  const last = sheets[1]!;
  const key = last.querySelector("footer")!;
  const pudding = [...last.querySelectorAll("strong")].find(
    (dish) => dish.textContent === "Pudding",
  )!;
  expect(pudding.compareDocumentPosition(key) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const lastColumns = [...last.querySelectorAll(".column")];
  const keyBox = key.getBoundingClientRect();
  expect(keyBox.left).toBeLessThan(lastColumns[1]!.getBoundingClientRect().left);
  expect(keyBox.right).toBeGreaterThan(lastColumns[0]!.getBoundingClientRect().right);
  const printed = await commands.printMenuPdf(`<!doctype html>${doc.documentElement.outerHTML}`);
  expect(
    printed.map((sheet) => sheet.match(/Soup|Toast|Pasta|Steak|Cake|Pudding/g)?.sort()),
  ).toEqual([
    ["Pasta", "Soup", "Steak", "Toast"],
    ["Cake", "Pudding"],
  ]);
});

it.each([1, 22])(
  "fits the allergen key beside the panel with %s main dishes",
  async (mainDishes) => {
    const doc = printDocument();
    const count = await renderPrintMenu(doc, {
      menuId: "lunch",
      menu: {
        name: "Lunch",
        language: "en",
        languages: ["en"],
        members: [
          ...Array.from({ length: mainDishes }, (_, i) => ({ ...pepper, name: `Main ${i + 1}` })),
          printSection(
            "drinks",
            "Drinks",
            Array.from({ length: 16 }, (_, i) => `Drink ${i + 1}`),
          ),
        ],
      },
      defaults: WAITRON_DEFAULTS,
      appearance: { textFont: "noto-sans", headingFont: "noto-sans" },
      preferences: {
        ...DEFAULT_CUSTOMER_MENU_PRINT,
        layout: "side-panel",
        paper: "a5",
        sidePanelSections: ["drinks"],
      },
      defaultLanguage: "en",
    });
    expect(count).toBe(2);
    const sheets = [...doc.querySelectorAll(".sheet")];
    const panel = sheets[1]!.querySelector(".panel")!;
    const key = doc.querySelector("footer")!;
    expect(panel.textContent).toContain("Drink 16");
    expect(panel.compareDocumentPosition(key) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(key.closest(".sheet")).toBe(sheets.at(-1));
    expect(key.getBoundingClientRect().right).toBeLessThan(panel.getBoundingClientRect().left);
    const printed = await commands.printMenuPdf(`<!doctype html>${doc.documentElement.outerHTML}`);
    expect(printed).toHaveLength(2);
    expect(printed[1]).toContain("Drink 16");
    expect(printed.at(-1)).toContain("Allergen key");
    if (mainDishes > 1) {
      expect(printed[1]).toContain(`Main ${mainDishes}`);
      const main = sheets[1]!.querySelector(".column")!;
      expect(key.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        main.lastElementChild!.getBoundingClientRect().bottom,
      );
    }
  },
);

it.each([
  ["style", "#102030", "rgb(16, 32, 48)", "rgb(255, 255, 255)"],
  ["white", "#f4d176", "rgb(244, 209, 118)", "rgb(0, 0, 0)"],
] as const)(
  "keeps a contrasting side panel on %s paper and breaks both areas together",
  async (pageColor, headingColor, fill, ink) => {
    const doc = printDocument();
    const count = await renderPrintMenu(doc, {
      menuId: "lunch",
      menu: {
        name: "Lunch",
        language: "en",
        languages: ["en"],
        members: [
          printSection("first", "Starters", ["Soup"]),
          printSection("second", "Drinks", ["Coffee"]),
          printSection("third", "Mains", ["Pasta"]),
          printSection("fourth", "Wine", ["Riesling"]),
        ],
      },
      defaults: WAITRON_DEFAULTS,
      preferences: {
        ...DEFAULT_CUSTOMER_MENU_PRINT,
        layout: "side-panel",
        pageColor,
        sidePanelSections: ["second", "fourth"],
        pageBreakSections: ["third"],
      },
      appearance: { pageColor: "#24302c", headingColor },
      defaultLanguage: "en",
    });
    const sheets = [...doc.querySelectorAll(".sheet")];
    const css = (element: Element) => doc.defaultView!.getComputedStyle(element);
    const [main, panel] = [...sheets[0]!.querySelectorAll(".column")];
    expect(count).toBe(2);
    expect(css(sheets[0]!).backgroundImage).toContain(fill);
    expect(css(panel!.querySelector("h2")!).color).toBe(ink);
    if (pageColor === "white")
      expect(css(sheets[0]!.querySelector("h1")!).color).toBe("rgb(36, 48, 44)");
    const [mainBox, panelBox] = [main!, panel!].map((column) => column.getBoundingClientRect());
    expect(panelBox!.left).toBeGreaterThanOrEqual(mainBox!.right);
    expect(panelBox!.width).toBeLessThan(mainBox!.width);
    expect(sheets.map((sheet) => sheet.querySelectorAll("footer").length)).toEqual([0, 1]);
    const printed = await commands.printMenuPdf(`<!doctype html>${doc.documentElement.outerHTML}`);
    expect(printed.map((sheet) => sheet.match(/Soup|Coffee|Pasta|Riesling/g)?.sort())).toEqual([
      ["Coffee", "Soup"],
      ["Pasta", "Riesling"],
    ]);
  },
);
