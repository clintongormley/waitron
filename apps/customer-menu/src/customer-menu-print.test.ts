import {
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

it("keeps a set menu printable when its choices span several sheets", async () => {
  const doc = printDocument();
  const count = await renderPrintMenu(doc, {
    menu: {
      name: "Lunch menus",
      language: "en",
      languages: ["en"],
      members: [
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
    preferences: { ...DEFAULT_CUSTOMER_MENU_PRINT, paper: "a5", orientation: "landscape" },
    defaultLanguage: "en",
  });
  const pages = [...doc.querySelectorAll(".sheet")];
  expect(count).toBe(pages.length);
  expect(pages.length).toBeGreaterThan(1);
  expect(pages[0]!.textContent).toMatch(/Two courses.*€18\.00[\s\S]*Starters\s+Soup/);
  const firstMain = pages.find((page) => page.textContent!.includes("Mains"));
  expect(firstMain?.textContent).toMatch(/Mains\s+Fish 1\s*\+€3\.00/);
  const lastChoice = [...pages.at(-1)!.querySelectorAll(".set-choice")].at(-1)!;
  expect(lastChoice.textContent).toContain("Fish 30");
  expect(doc.defaultView!.getComputedStyle(lastChoice.closest(".block")!).borderBlockEndStyle).toBe(
    "solid",
  );
  expect(
    doc.defaultView!.getComputedStyle(doc.querySelector(".dish")!.closest(".block")!)
      .borderBlockEndStyle,
  ).toBe("none");
  expect(doc.body.textContent).not.toContain("€0.00");
});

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
      { ...pepper, variants: [portion] },
      { ...pepper, name: "Soup", image: "missing" },
      { ...pepper, name: "Cheese", image: null, allergens: null, dietary: [] },
    ],
  };
  for (const photos of ["small", "large"] as const) {
    expect(
      await renderPrintMenu(doc, {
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
    expect(doc.defaultView!.getComputedStyle(doc.querySelector(".sheet")!).backgroundColor).toBe(
      "rgb(255, 255, 255)",
    );
  }
});

it.each([false, true])(
  "refuses to clip an oversized dish on A5 (after a small dish %s)",
  async (afterSmall) => {
    const oversize = { ...pepper, description: "Roasted pepper. ".repeat(1000) };
    expect(
      await renderPrintMenu(printDocument(), {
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
