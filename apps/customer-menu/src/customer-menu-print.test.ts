import {
  DEFAULT_CUSTOMER_MENU_PRINT,
  type GuestMember,
  type PublicGuestMenu,
} from "@waitron/shared";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import { afterEach, expect, it } from "vitest";
import { commands } from "vitest/browser";

declare module "vitest/browser" {
  interface BrowserCommands {
    printMenuPdf: (html: string) => Promise<string[]>;
  }
}

import { renderPrintMenu } from "./customer-menu-print.js";

const frames: HTMLIFrameElement[] = [];
afterEach(() => frames.splice(0).forEach((frame) => frame.remove()));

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
    members: [{ kind: "section", name: "Starters", members: dishes }],
  };
  const frame = document.createElement("iframe");
  document.body.append(frame);
  frames.push(frame);
  const doc = frame.contentDocument!;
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

it("prints the set menu's courses and only prices its supplements", async () => {
  const frame = document.createElement("iframe");
  document.body.append(frame);
  frames.push(frame);
  const doc = frame.contentDocument!;
  await renderPrintMenu(doc, {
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
              choices: [{ name: "Fish", price: "3.00", unit: "", allergens: null, dietary: [] }],
            },
          ],
        },
      ],
    },
    defaults: WAITRON_DEFAULTS,
    preferences: DEFAULT_CUSTOMER_MENU_PRINT,
    defaultLanguage: "en",
  });
  const menu = doc.querySelector(".dish")!;
  expect(menu.textContent).toMatch(/Starters\s+Soup\s+Mains\s+Fish\s*\+€3\.00/);
  expect(menu.textContent).not.toContain("€0.00");
});
