import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, measured, mountWidget, textRects } from "./test-helpers.js";
import { courses, daily, filtered } from "../../test/set-menu-widgets.js";
import { LastOrders } from "../state/last-orders.js";
import { currentLocale, setLocale } from "../i18n/t.js";

import { TillSetMenuFolder } from "./set-menu-folder.js";

afterEach(cleanupWidgets);

async function mount() {
  return mountWidget<TillSetMenuFolder>("till-set-menu-folder", {
    copy: daily,
    versionId: "lunch",
    courseNames: courses,
  });
}

it("lists each portion dish under its first matching heading with its set-menu price", async () => {
  const { el } = await mount();
  const groups = Array.from(el.shadowRoot?.querySelectorAll("section") ?? [], (section) => [
    section.querySelector("h3")!.textContent!.trim(),
    Array.from(section.querySelectorAll("wt-button"), (button) =>
      button.textContent!.replace(/\s+/g, " ").trim(),
    ),
  ]);
  expect(groups).toEqual([
    ["2 × Starter", ["Soup Included"]],
    ["Main or Starter", ["Sirloin +€5.00"]],
    ["Drink", ["Water Included · Sold out"]],
  ]);
  expect(el.shadowRoot!.querySelector("wt-button[disabled]")!.textContent).toContain("Water");
});

it("joins alternative courses in Galician", async () => {
  const previous = currentLocale();
  try {
    setLocale("gl-ES");
    const { el } = await mount();
    const headings = [...el.shadowRoot!.querySelectorAll("section h3")].map((heading) =>
      heading.textContent!.trim(),
    );
    expect(headings).toContain("Main ou Starter");
  } finally {
    setLocale(previous);
  }
});

it("draws no button to add a set menu and asks the order to pick the served offer", async () => {
  const { el } = await mount();
  const picked: unknown[] = [];
  el.addEventListener("pick-set-menu-dish", (event) => picked.push((event as CustomEvent).detail));
  const buttons = [...(el.shadowRoot?.querySelectorAll("wt-button") ?? [])];
  expect(buttons.map((button) => button.textContent!.replace(/\s+/g, " ").trim())).toEqual([
    "Soup Included",
    "Sirloin +€5.00",
    "Water Included · Sold out",
  ]);
  await userEvent.click(buttons[1]!);
  expect(picked).toEqual([{ setMenuId: "daily", offer: daily.offers[1], versionId: "lunch" }]);
});

it("uses a listed variant's course and surcharge when a dish is sold as a variant", async () => {
  const base = daily.offers[0]!;
  const glass = {
    ...base,
    id: "glass",
    name: "Glass",
    unitPrice: "2.00",
    menuPrice: null,
    pricingUnit: "each" as const,
  };
  const wine = {
    ...base,
    name: "Wine",
    unitPrice: "12.00",
    countsAsCourseId: null,
    variants: [glass],
    variantCountsAs: { glass: "drink" },
  };
  const { el } = await mountWidget<TillSetMenuFolder>("till-set-menu-folder", {
    copy: { ...daily, offers: [wine] },
    courseNames: courses,
    versionId: "lunch",
  });
  const drink = el.shadowRoot!.querySelectorAll("section")[2]!;
  expect(drink.querySelector("h3")!.textContent!.trim()).toBe("Drink");
  expect(drink.querySelector("wt-button")?.textContent?.replace(/\s+/g, " ").trim()).toBe(
    "Wine +€2.00",
  );
});

it("clocks a choice within ten minutes of its stop and fades a stopped one, which still taps", async () => {
  const now = Date.now();
  const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
  const dish = (menuItemId: string, menuVersionId: string, minutes: number) => ({
    menuId: "menu-lunch",
    menuItemId,
    menuVersionId,
    stopsAt: at(minutes),
    stationId: "st-kitchen",
    ownStop: true,
    noPreparation: false,
  });
  const { el } = await mountWidget<TillSetMenuFolder>("till-set-menu-folder", {
    copy: daily,
    versionId: "lunch",
    courseNames: courses,
    lastOrders: LastOrders.read({
      stations: [{ id: "st-kitchen", name: "Kitchen" }],
      menus: [{ menuId: "menu-lunch", periodName: "Lunch", ended: false, until: null }],
      // Another full menu's copy of the soup has stopped; this folder's has not.
      dishes: [dish("soup", "dinner", -1), dish("soup", "lunch", 5), dish("sirloin", "lunch", -1)],
      now: at(0),
      timeZone: "Europe/Madrid",
    }),
  });
  const picked: unknown[] = [];
  el.addEventListener("pick-set-menu-dish", (event) => picked.push((event as CustomEvent).detail));
  const [soup, sirloin] = [...el.shadowRoot!.querySelectorAll<HTMLElement>("wt-button")];
  const words = (button: HTMLElement) =>
    button.querySelector(".last-orders-words")?.textContent!.replace(/\s+/g, " ").trim();
  expect([soup!.dataset.lastOrders, sirloin!.dataset.lastOrders]).toEqual(["clock", "stopped"]);
  for (const button of [soup!, sirloin!])
    expect(button.querySelector('wt-icon.last-orders[name="clock"]')).not.toBeNull();
  expect([words(soup!), words(sirloin!)]).toEqual([
    ", Kitchen last orders in 5 min",
    ", Kitchen closed",
  ]);
  const token = (property: "color" | "backgroundColor", name: string) => {
    const probe = document.createElement("span");
    probe.style[property] = `var(--wt-color-${name})`;
    el.shadowRoot!.append(probe);
    const value = getComputedStyle(probe)[property];
    probe.remove();
    return value;
  };
  // A tint on every choice, so only a stopped look that sets its own background shows the surface.
  el.style.setProperty("--wt-action-background", "var(--wt-color-surface-sunken)");
  const face = (button: HTMLElement) =>
    getComputedStyle(button.shadowRoot!.querySelector("[part~='button']")!);
  const clock = (button: HTMLElement) => button.querySelector<HTMLElement>("wt-icon.last-orders")!;
  expect(token("backgroundColor", "surface")).not.toBe(token("backgroundColor", "surface-sunken"));
  expect(token("color", "text")).not.toBe(token("color", "text-muted"));
  expect([face(sirloin!).color, face(sirloin!).backgroundColor]).toEqual([
    token("color", "text-muted"),
    token("backgroundColor", "surface"),
  ]);
  expect([face(soup!).color, face(soup!).backgroundColor]).toEqual([
    token("color", "text"),
    token("backgroundColor", "surface-sunken"),
  ]);
  expect([getComputedStyle(clock(soup!)).color, getComputedStyle(clock(sirloin!)).color]).toEqual([
    token("color", "text"),
    token("color", "text-muted"),
  ]);
  const box = clock(sirloin!).getBoundingClientRect();
  expect([box.width, box.height]).toEqual([14, 14]);
  expect(sirloin!.querySelector(".last-orders-words")!.getBoundingClientRect().width).toBe(1);
  await userEvent.click(sirloin!);
  expect(picked).toEqual([{ setMenuId: "daily", offer: daily.offers[1], versionId: "lunch" }]);
});

function shownChoices(el: TillSetMenuFolder): [string, boolean][] {
  return Array.from(el.shadowRoot!.querySelectorAll("wt-button"), (button) => [
    button.textContent!.replace(/\s+/g, " ").trim(),
    button.hasAttribute("disabled"),
  ]);
}

it("greys a choice the menu filter rules out and keeps one it allows", async () => {
  const [soup, sirloin] = daily.offers;
  const { el } = await mountWidget<TillSetMenuFolder>("till-set-menu-folder", {
    copy: { ...daily, offers: [{ ...soup!, dietaryDeclarations: ["vegetarian"] }, sirloin!] },
    versionId: "lunch",
    courseNames: courses,
    choiceOf: filtered({ diets: ["no-meat"], exclude: {} }),
  });
  expect(shownChoices(el)).toEqual([
    ["Soup Included", false],
    ["Sirloin +€5.00 · Nothing matches the filter", true],
  ]);
});

it("greys a choice holding an allergen the filter hides", async () => {
  const [soup, sirloin] = daily.offers;
  const { el } = await mountWidget<TillSetMenuFolder>("till-set-menu-folder", {
    copy: {
      ...daily,
      offers: [
        { ...soup!, allergens: { milk: {} } },
        { ...sirloin!, allergens: {} },
      ],
    },
    versionId: "lunch",
    courseNames: courses,
    choiceOf: filtered({ diets: [], exclude: { milk: "all" } }),
  });
  expect(shownChoices(el)).toEqual([
    ["Soup Included · Nothing matches the filter", true],
    ["Sirloin +€5.00", false],
  ]);
});

it("wraps a greyed choice on a phone as one sentence, its notice after the name", async () => {
  await page.viewport(390, 900);
  try {
    const roast = {
      ...daily.offers[1]!,
      name: "Roast chicken with rosemary potatoes, garlic, thyme and a red wine gravy",
    };
    const { el } = await mountWidget<TillSetMenuFolder>("till-set-menu-folder", {
      copy: { ...daily, offers: [roast] },
      versionId: "lunch",
      courseNames: courses,
      choiceOf: filtered({ diets: ["no-meat"], exclude: {} }),
    });
    await measured();
    const button = el.shadowRoot!.querySelector("wt-button")!;
    const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    while (walker.nextNode()) texts.push(walker.currentNode as Text);
    const name = texts.find((node) => node.data.includes("Roast chicken"))!;
    const notice = texts.find((node) => node.data.includes("Nothing matches"))!;
    const nameLines = textRects(name);
    const noticeStart = textRects(notice)[0]!;
    expect(nameLines.length).toBeGreaterThan(1);
    expect(noticeStart.top).toBeGreaterThanOrEqual(nameLines.at(-1)!.top - 1);
  } finally {
    await page.viewport(1280, 900);
  }
});

it("balances a greyed choice's lines when it wraps, leaving no word alone on the last", async () => {
  const roast = { ...daily.offers[1]!, name: "Roast chicken", unitPrice: "0.00" };
  const { el } = await mountWidget<TillSetMenuFolder>("till-set-menu-folder", {
    copy: { ...daily, offers: [roast] },
    versionId: "lunch",
    courseNames: courses,
    choiceOf: filtered({ diets: ["no-meat"], exclude: {} }),
  });
  const button = el.shadowRoot!.querySelector("wt-button")!;
  const label = button.querySelector("span")!;
  expect(label.textContent!.replace(/\s+/g, " ").trim()).toBe(
    "Roast chicken Included · Nothing matches the filter",
  );
  // Just too narrow for one line, as a phone's menu panel left it: greedy wrapping leaves "filter".
  el.style.display = "block";
  el.style.width = `${button.getBoundingClientRect().width - 20}px`;
  await measured();
  const lines = new Map<number, { left: number; right: number }>();
  for (const rect of textRects(label)) {
    const top = Math.round(rect.top);
    const line = lines.get(top);
    lines.set(top, {
      left: Math.min(line?.left ?? rect.left, rect.left),
      right: Math.max(line?.right ?? rect.right, rect.right),
    });
  }
  const widths = [...lines.values()].map(({ left, right }) => right - left);
  expect(widths).toHaveLength(2);
  expect(Math.min(...widths)).toBeGreaterThan(Math.max(...widths) / 2);
});

it("shows a choice whose only variant the filter leaves is sold out as sold out", async () => {
  const base = daily.offers[0]!;
  const variant = (id: string, name: string, price: string, extra: object) => ({
    ...base,
    id,
    name,
    unitPrice: price,
    menuPrice: null,
    pricingUnit: "each" as const,
    ...extra,
  });
  const wine = (name: string, milkFreeAvailable: boolean) => ({
    ...base,
    id: name,
    name,
    countsAsCourseId: null,
    variants: [
      variant(`${name}-glass`, "Glass", "2.00", {
        allergens: { milk: {} },
        available: !milkFreeAvailable,
      }),
      variant(`${name}-bottle`, "Bottle", "3.00", { allergens: {}, available: milkFreeAvailable }),
    ],
    variantCountsAs: { [`${name}-glass`]: "drink", [`${name}-bottle`]: "drink" },
  });
  const { el } = await mountWidget<TillSetMenuFolder>("till-set-menu-folder", {
    copy: { ...daily, offers: [wine("Wine", false), wine("Cava", true)] },
    versionId: "lunch",
    courseNames: courses,
    choiceOf: filtered({ diets: [], exclude: { milk: "all" } }),
  });
  expect(shownChoices(el)).toEqual([
    ["Wine +€3.00 · Sold out", true],
    ["Cava +€3.00", false],
  ]);
});
