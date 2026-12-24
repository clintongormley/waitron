import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import {
  DEFAULT_CUSTOMER_MENU_PRINT,
  contentLanguageDisplayName,
  guestMenuWords,
  type CustomerMenuAppearance,
  type CustomerMenuPhotoSize,
  type PublicGuestMenu,
} from "@waitron/shared";
import { expectNoA11yViolations } from "@waitron/ui/src/a11y-helpers.js";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import { menuAppearances, published } from "../test/published-menu.js";
import { prepareMenuAppearance } from "./customer-menu-appearance.js";
import { renderPrintMenu } from "./customer-menu-print.js";
import { mountCustomerMenu } from "./main.js";
import "./main.css";

const image = `${"a".repeat(64)}.webp`;
const dishPhotos = {
  list: "/_customer-menu/photos/roast-pepper-square.webp",
  detail: "/_customer-menu/photos/roast-pepper-detail.webp",
};
const menu: PublicGuestMenu = {
  name: "Lunch for guests",
  language: "en",
  languages: ["en", "es"],
  members: [
    {
      kind: "product",
      name: "Roast pepper",
      description: "",
      image,
      price: { min: "6.50", max: "6.50" },
      unit: "",
      allergens: {},
      dietary: [],
      variants: [],
      modifiers: [],
    },
  ],
};

function openMenu(
  photos: CustomerMenuPhotoSize,
  photoUrls: Record<string, typeof dishPhotos>,
  published = menu,
  appearance?: unknown,
  logoUrl?: string,
  {
    order,
    address = "lunch",
    cloudOrigin,
    defaultLanguage = "en",
  }: {
    order?: { place: string; label: string; pass?: string; visit?: boolean; tablePay?: boolean };
    address?: string;
    cloudOrigin?: string;
    defaultLanguage?: string;
  } = {},
) {
  const data = document.createElement("script");
  data.type = "application/json";
  data.id = "customer-menu-data";
  data.textContent = JSON.stringify({
    address,
    order,
    defaultLanguage,
    photos,
    menu: published,
    photoUrls,
    logoUrl,
    appearance,
    cloudOrigin,
  });
  const main = document.createElement("main");
  main.id = "customer-menu";
  document.body.append(data, main);
  mountCustomerMenu(document);
  return main;
}

const viewport = [innerWidth, innerHeight] as const;
afterEach(async () => {
  document.querySelector("#customer-menu")?.remove();
  document.querySelector("#customer-menu-data")?.remove();
  document.documentElement.lang = "en";
  document.documentElement.style.removeProperty("color-scheme");
  document.title = "";
  if (innerWidth !== viewport[0] || innerHeight !== viewport[1]) await page.viewport(...viewport);
});

it("reads the published snapshot into the page's main heading and language links", async () => {
  openMenu("large", {});
  const main = page.getByRole("main");
  await expect
    .element(main.getByRole("heading", { level: 1, name: "Lunch for guests" }))
    .toBeVisible();
  expect(document.querySelector("details")?.open).toBe(false);
  await main.getByText("EN", { exact: true }).click();
  await expect
    .element(main.getByRole("link", { name: contentLanguageDisplayName("es", "es") }))
    .toHaveAttribute("href", "/lunch/es");
  await expect
    .element(main.getByRole("link", { name: "English" }))
    .toHaveAttribute("aria-current", "page");
  const current = main.getByRole("link", { name: "English" }).element();
  expect.soft(getComputedStyle(current).textDecorationLine).toBe("none");
  expect(getComputedStyle(current, "::after").content).toContain("✓");
  expect(page.getByRole("button", { name: "Add Roast pepper" }).query()).toBeNull();
  expect(document.title).toBe("Lunch for guests");
});

const dishId = "e63762b0-da86-4f4e-920b-23de0e97ab33";
const dishPath = `/lunch/en/dish/${dishId}`;
const shareableDish = { ...menu.members[0]!, dishId, kind: "product" } as Extract<
  PublicGuestMenu["members"][number],
  { kind: "product" }
>;

function atPath(path: string) {
  const url = location.href;
  const state = history.state;
  const scrollRestoration = history.scrollRestoration;
  onTestFinished(() => {
    history.replaceState(state, "", url);
    expect(history.scrollRestoration).toBe(scrollRestoration);
  });
  history.replaceState(null, "", path);
}

it("shares a dish link and returns to the listing that opened it", async () => {
  await page.viewport(390, 600);
  atPath("/lunch/en");
  const section = (name: string) => ({
    kind: "section" as const,
    name,
    members: [
      shareableDish,
      ...Array.from({ length: 10 }, (_, n) => ({
        ...shareableDish,
        name: `Dish ${n}`,
        dishId: undefined,
      })),
    ],
  });
  const main = openMenu("none", {}, { ...menu, members: [section("Lunch"), section("Dinner")] });
  expect(history.scrollRestoration).toBe("manual");
  const second = page.getByText("Roast pepper", { exact: true }).nth(1);
  const opener = await second.findElement();
  opener.scrollIntoView({ block: "center" });
  const top = window.scrollY;
  expect(top).toBeGreaterThan(0);
  await second.click();
  expect(location.pathname).toBe(dishPath);
  expect(opener).toHaveAttribute("href", dishPath);
  expect(document.title).toBe("Roast pepper");
  const heading = page.getByRole("heading", { name: "Roast pepper" });
  const shadow = main.firstElementChild!.shadowRoot!;
  await expect.poll(() => shadow.activeElement).toBe(await heading.findElement());
  history.back();
  await expect.poll(() => shadow.activeElement).toBe(opener);
  expect(location.pathname).toBe("/lunch/en");
  expect(scrollY).toBe(top);
  history.forward();
  await expect.poll(() => shadow.activeElement).toBe(await heading.findElement());
  const stepBack = vi.spyOn(history, "back");
  onTestFinished(() => stepBack.mockRestore());
  await page.getByRole("button", { name: "Back to menu" }).click();
  expect(stepBack).toHaveBeenCalledOnce();
  await expect.poll(() => shadow.activeElement).toBe(opener);
  expect(location.pathname).toBe("/lunch/en");
  expect(scrollY).toBe(top);
});

const setMenu = {
  kind: "set_menu" as const,
  name: "Two courses",
  price: "18.50",
  lines: [{ count: 1, courses: ["Dessert"], choices: [] }],
};

it("closes an open set menu on the browser's Back and stays on the menu page", async () => {
  // Without an entry of its own, Back would leave the test page rather than fail an assertion.
  history.pushState(null, "", location.href);
  atPath("/lunch/en");
  const main = openMenu("none", {}, { ...menu, members: [shareableDish, setMenu] });
  const shadow = main.firstElementChild!.shadowRoot!;
  const button = page.getByRole("button", { name: "Two courses", exact: true });
  const opener = await button.findElement();
  await button.click();
  await expect
    .poll(() => shadow.activeElement)
    .toBe(await page.getByRole("heading", { name: "Two courses" }).findElement());
  expect(location.pathname).toBe("/lunch/en");
  history.back();
  await expect.poll(() => shadow.activeElement).toBe(opener);
  expect(location.pathname).toBe("/lunch/en");
  expect(document.title).toBe("Lunch for guests");
});

it("steps back through a set menu's own entry from its Back to menu control", async () => {
  atPath("/lunch/en");
  const main = openMenu("none", {}, { ...menu, members: [shareableDish, setMenu] });
  const shadow = main.firstElementChild!.shadowRoot!;
  const push = vi.spyOn(history, "pushState");
  const stepBack = vi.spyOn(history, "back");
  onTestFinished(() => {
    push.mockRestore();
    stepBack.mockRestore();
  });
  const opener = await page.getByRole("button", { name: "Two courses", exact: true }).findElement();
  for (const round of [1, 2]) {
    await page.getByRole("button", { name: "Two courses", exact: true }).click();
    expect(push).toHaveBeenCalledTimes(round);
    expect(location.pathname).toBe("/lunch/en");
    await page.getByRole("button", { name: "Back to menu" }).click();
    expect(stepBack).toHaveBeenCalledTimes(round);
    await expect.poll(() => shadow.activeElement).toBe(opener);
    expect(history.state).toBeNull();
    expect(location.pathname).toBe("/lunch/en");
  }
});

it("keeps the dish in its language links until the guest returns to the list", async () => {
  atPath("/lunch/en");
  openMenu("none", {}, { ...menu, members: [shareableDish] });
  const dish = page.getByRole("link", { name: "Roast pepper" });
  const link = await dish.findElement();
  let handledByBrowser = false;
  link.addEventListener(
    "click",
    (event) => {
      handledByBrowser = !event.defaultPrevented;
      event.preventDefault();
    },
    { once: true },
  );
  link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }));
  expect(handledByBrowser).toBe(true);
  expect(location.pathname).toBe("/lunch/en");
  await dish.click();
  const chooser = page.getByText("EN", { exact: true });
  await expect.element(chooser).toBeVisible();
  await chooser.click();
  const spanish = page.getByRole("link", { name: contentLanguageDisplayName("es", "es") });
  await expect.element(spanish).toHaveAttribute("href", `/lunch/es/dish/${dishId}`);
  await page.getByRole("button", { name: "Back to menu" }).click();
  await expect.element(chooser).toBeVisible();
  await chooser.click();
  await expect.element(spanish).toHaveAttribute("href", "/lunch/es");
});

it.each([
  { name: "no other dish is shown", remaining: [] },
  {
    name: "another dish reuses its link",
    remaining: [
      { ...shareableDish, name: "House bread", dishId: "10000000-0000-4000-8000-000000000001" },
    ],
  },
])(
  "returns to the list heading after filtering out an opener when $name",
  async ({ remaining }) => {
    atPath("/lunch/en");
    const main = openMenu(
      "none",
      {},
      {
        ...menu,
        members: [shareableDish, ...remaining],
      },
    );
    const shadow = main.firstElementChild!.shadowRoot!;
    const dish = page.getByRole("link", { name: "Roast pepper" });
    await dish.click();
    history.back();
    const search = page.getByRole("searchbox", { name: "Search dishes" });
    await search.fill("Bread");
    await expect.element(dish).not.toBeInTheDocument();
    history.forward();
    await page.getByRole("button", { name: "Back to menu" }).click();
    const listHeading = await page.getByRole("heading", { name: "Lunch for guests" }).findElement();
    await expect.poll(() => shadow.activeElement).toBe(listHeading);
  },
);

it.each([true, false])("opens a localized direct dish link when listed is %s", async (listed) => {
  atPath(`/lunch/es/dish/${dishId}`);
  const main = openMenu(
    "none",
    {},
    {
      ...menu,
      name: "Daily menu",
      language: "es",
      members: listed ? [{ ...shareableDish, name: "Daily special" }] : [],
    },
  );
  const shadow = main.firstElementChild!.shadowRoot!;
  const heading = (name: string) => page.getByRole("heading", { level: 1, name });
  await expect
    .poll(() => shadow.activeElement)
    .toBe(await heading(listed ? "Daily special" : "Daily menu").findElement());
  if (listed) {
    expect(getComputedStyle(heading("Daily special").element()).outlineStyle).toBe("none");
    await page.getByText("ES", { exact: true }).click();
    await expect
      .element(page.getByRole("link", { name: "English" }))
      .toHaveAttribute("href", dishPath);
    await page.getByRole("button", { name: guestMenuWords("es", "en").text.backToMenu! }).click();
    await expect.poll(() => shadow.activeElement).toBe(await heading("Daily menu").findElement());
  }
  expect(shadow.querySelector("article")?.lang).toBe("es");
  expect(location.pathname).toBe("/lunch/es");
  expect(document.title).toBe("Daily menu");
});

it("uses the separate snapshot URLs for the dish list, detail and logo", async () => {
  const logoUrl = "/_customer-menu/photos/brand.webp";
  const appearance = prepareMenuAppearance(WAITRON_DEFAULTS, { logoImage: image });
  const main = openMenu("small", { [image]: dishPhotos }, menu, appearance, logoUrl);
  const customer = main.querySelector("customer-menu-page")!;
  await customer.updateComplete;
  expect(customer.shadowRoot!.querySelector("header img")?.getAttribute("src")).toBe(logoUrl);
  expect(customer.shadowRoot!.querySelector(".dish img")?.getAttribute("src")).toBe(
    dishPhotos.list,
  );
  await page.getByRole("button", { name: "Roast pepper", exact: true }).click();
  expect(customer.shadowRoot!.querySelector(".detail img")?.getAttribute("src")).toBe(
    dishPhotos.detail,
  );
});

it.each([
  { photos: "large", photoUrls: {}, name: "the snapshot has no URL" },
  { photos: "none", photoUrls: { [image]: dishPhotos }, name: "Photos is None" },
] as const)("omits the photo when $name", async ({ photos, photoUrls }) => {
  const main = openMenu(photos, photoUrls);
  await expect.element(page.getByRole("button", { name: "Roast pepper" })).toBeVisible();
  expect(main.firstElementChild?.shadowRoot?.querySelector("img")).toBeNull();
});

it("opens a single-language snapshot in the built-in light palette without a language chooser", async () => {
  const main = openMenu("none", {}, { ...menu, language: "es", languages: ["es"] });
  await expect.element(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(document.documentElement.lang).toBe("es");
  expect(main.querySelector("details")).toBeNull();
  const article = main.firstElementChild!.shadowRoot!.querySelector("article")!;
  expect.soft(getComputedStyle(article).color).toBe("rgb(35, 31, 32)");
  expect(getComputedStyle(document.documentElement).colorScheme).toBe("light");
});

it.each([
  { name: "a null style", appearance: null },
  { name: "an unsupported page colour", appearance: { pageColor: "#abc" } },
  { name: "a page colour given as a list", appearance: { pageColor: ["#ffffff"] } },
  { name: "an unsupported font", appearance: { ...menuAppearances.dark, textFont: "display" } },
])(
  "keeps the built-in palette when snapshot preparation receives $name",
  async ({ appearance }) => {
    const prepared = prepareMenuAppearance(WAITRON_DEFAULTS, appearance as CustomerMenuAppearance);
    const main = openMenu("none", {}, menu, prepared);
    const customer = main.querySelector("customer-menu-page")!;
    await customer.updateComplete;
    const article = customer.shadowRoot!.querySelector("article")!;
    expect(article.querySelector("h1")).toHaveTextContent("Lunch for guests");
    expect.soft(getComputedStyle(article).backgroundColor).toBe("rgb(247, 247, 248)");
    expect(getComputedStyle(document.documentElement).colorScheme).toBe("light");
  },
);

it.each(["light", "dark"] as const)(
  "opens the language chooser in the prepared %s style",
  async (scheme) => {
    await page.viewport(390, 900);
    atPath("/lunch/en");
    const longTitle = { ...menu, name: "Lunch for our guests today", members: [shareableDish] };
    const root = openMenu("none", {}, longTitle, {
      scheme,
      tokens: {
        "--wt-menu-heading-color": menuAppearances[scheme].headingColor,
        "--wt-color-bg": menuAppearances[scheme].pageColor,
      },
    });
    const heading = page.getByRole("heading", { level: 1, name: longTitle.name });
    await expect.element(heading).toBeVisible();
    expect.soft(getComputedStyle(document.documentElement).colorScheme).toBe(scheme);
    expect
      .soft(getComputedStyle(heading.element()).color)
      .toBe(scheme === "light" ? "rgb(140, 47, 27)" : "rgb(245, 185, 149)");
    await page.getByText("EN", { exact: true }).click();
    await expect.element(page.getByRole("link", { name: "English" })).toBeVisible();
    const chooser = page.getByRole("navigation", { name: "Languages" }).element();
    const bounds = chooser.getBoundingClientRect();
    expect.soft(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(innerWidth);
    await expectNoA11yViolations(root);
    await page.getByText("EN", { exact: true }).click();
    await page.getByRole("link", { name: "Roast pepper" }).click();
    await page.getByText("EN", { exact: true }).click();
    const dishChooser = page.getByRole("navigation", { name: "Languages" });
    await expect.element(dishChooser).toBeVisible();
    expect(dishChooser.element().getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth);
    await expectNoA11yViolations(root);
    await page.getByRole("button", { name: "Back to menu" }).click();
    await expect.element(heading).toBeVisible();
  },
);

const cloudOrigin = "https://cloud.example";
const reportPage = (path: string, lang: string) =>
  `${cloudOrigin}/report#menu=${encodeURIComponent(location.origin + path)}&lang=${lang}`;
const courseMenu = published().menu.members.find((member) => member.kind === "set_menu")!;
const reportMenu = (language: string): PublicGuestMenu => ({
  ...menu,
  language,
  members: [
    shareableDish,
    courseMenu,
    {
      ...courseMenu,
      name: "Plain set",
      lines: [{ ...courseMenu.lines[0]!, choices: [] }],
    },
  ],
});
const reportLinks = (root: ParentNode, name: string) =>
  [...root.querySelectorAll("a")].filter(
    (link) => link.textContent?.trim() === name && link.checkVisibility(),
  );

it.each([
  ["en", "en"],
  ["es", "es"],
  ["ca-ES", "es"],
  ["ca-ES-valencia", "es"],
  ["gl", "es"],
])("ends the menu, a dish and a set menu with the report link in %s", async (language, lang) => {
  const { text } = guestMenuWords(language, "en");
  const name = text.reportContent!;
  const back = text.backToMenu!;
  await page.viewport(390, 844);
  const menuPath = `/lunch/${language}`;
  atPath(menuPath);
  const main = openMenu("none", {}, reportMenu(language), undefined, undefined, { cloudOrigin });
  const shadow = main.querySelector("customer-menu-page")!.shadowRoot!;
  const link = page.getByRole("link", { name, exact: true });
  const isLastLine = async (path: string) => {
    await expect.element(link).toHaveAttribute("href", reportPage(path, lang));
    const element = link.element() as HTMLElement;
    const box = element.getBoundingClientRect();
    expect(box.height).toBeGreaterThanOrEqual(44);
    const article = shadow.querySelector("article")!;
    const style = getComputedStyle(article);
    expect(box.left).toBe(article.getBoundingClientRect().left + parseFloat(style.paddingLeft));
    const lines = [
      ...shadow.querySelectorAll("p, li, h2, footer, .declarations, .set-menu"),
    ].filter((item) => item.checkVisibility());
    expect(lines.length).toBeGreaterThan(0);
    for (const item of lines)
      expect(item.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.top);
    expect(element.closest("[lang]")).toHaveAttribute(
      "lang",
      guestMenuWords(language, "en").language,
    );
    expect(getComputedStyle(element).textDecorationLine).toBe("underline");
    expect(element).toHaveAttribute("target", "_top");
  };
  await isLastLine(menuPath);

  await page.getByRole("link", { name: "Roast pepper", exact: true }).click();
  await isLastLine(`${menuPath}/dish/${dishId}`);
  await page.getByRole("button", { name: back }).click();
  for (const set of [courseMenu.name, "Plain set"]) {
    await page.getByRole("button", { name: set, exact: true }).click();
    await expect.element(page.getByRole("heading", { level: 1, name: set })).toBeVisible();
    await isLastLine(menuPath);
    await page.getByRole("button", { name: back }).click();
    await expect.element(page.getByRole("link", { name: "Roast pepper" })).toBeVisible();
  }
});

it("opens the report form in the language of the link's words", async () => {
  atPath("/lunch/eu");
  openMenu("none", {}, reportMenu("eu"), undefined, undefined, {
    cloudOrigin,
    defaultLanguage: "es",
  });
  await expect
    .element(page.getByRole("link", { name: "Denunciar contenido ilegal", exact: true }))
    .toHaveAttribute("href", reportPage("/lunch/eu", "es"));
});

it("keeps a menu address that needs encoding whole in the report link", async () => {
  const path = "/bar%20%26%20grill/en";
  atPath(path);
  openMenu("none", {}, reportMenu("en"), undefined, undefined, {
    address: "bar & grill",
    cloudOrigin,
  });
  const link = page.getByRole("link", { name: "Report illegal content" });
  await expect.element(link).toHaveAttribute("href", reportPage(path, "en"));
  const { hash } = new URL((link.element() as HTMLAnchorElement).href);
  expect(new URLSearchParams(hash.slice(1)).get("menu")).toBe(location.origin + path);
});

it("has no report link without a Cloud address", async () => {
  atPath("/lunch/en");
  const name = "Report illegal content";
  const main = openMenu("none", {}, reportMenu("en"));
  const customer = main.querySelector("customer-menu-page")!;
  await customer.updateComplete;
  expect(reportLinks(customer.shadowRoot!, name)).toEqual([]);
  await page.getByRole("link", { name: "Roast pepper", exact: true }).click();
  await expect.element(page.getByRole("heading", { level: 1, name: "Roast pepper" })).toBeVisible();
  expect(reportLinks(customer.shadowRoot!, name)).toEqual([]);
  customer.cloudOrigin = cloudOrigin;
  await customer.updateComplete;
  expect(reportLinks(customer.shadowRoot!, name)).toHaveLength(1);
});

it("leaves the report link off the printed menu", async () => {
  atPath("/lunch/en");
  const name = "Report illegal content";
  const main = openMenu("none", {}, reportMenu("en"), undefined, undefined, { cloudOrigin });
  const customer = main.querySelector("customer-menu-page")!;
  await customer.updateComplete;
  expect(customer.shadowRoot!.textContent).toContain(name);
  const frame = document.createElement("iframe");
  onTestFinished(() => frame.remove());
  document.body.append(frame);
  const paper = frame.contentDocument!;
  await renderPrintMenu(paper, {
    menuId: "lunch",
    menu: reportMenu("en"),
    defaults: WAITRON_DEFAULTS,
    preferences: DEFAULT_CUSTOMER_MENU_PRINT,
    defaultLanguage: "en",
  });
  expect(paper.body.textContent).toContain("Roast pepper");
  expect(paper.body.textContent).not.toContain(name);
  expect(paper.querySelectorAll("a")).toHaveLength(0);
});

it.each(["light", "dark"] as const)("draws an accessible report link in %s", async (theme) => {
  await page.viewport(390, 844);
  atPath("/lunch/en");
  const main = openMenu(
    "none",
    {},
    reportMenu("en"),
    prepareMenuAppearance(WAITRON_DEFAULTS, menuAppearances[theme]),
    undefined,
    { cloudOrigin },
  );
  await expect.element(page.getByRole("link", { name: "Report illegal content" })).toBeVisible();
  await expectNoA11yViolations(main);
});

it("refreshes the area's sold-out dishes every ten seconds only while visible", async () => {
  atPath("/_order/t/guest");
  const key = JSON.stringify(["guest-basket", location.pathname, "lunch"]);
  onTestFinished(() => sessionStorage.removeItem(key));
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  let products: string[] = [];
  let state = "open";
  let menuVersionId = "lunch";
  const read = vi.spyOn(window, "fetch").mockImplementation(async (url) => {
    if (url === "/_order/api/menu/dinner/en" || url === "/_order/api/menu/supper/en") {
      const members =
        menuVersionId === "dinner" ? [{ ...dish, price: { min: "8.00", max: "8.00" } }] : [];
      return Response.json({
        menu: {
          ...menu,
          name: "Evening",
          members,
          ordering: { edition: menuVersionId, maxQuantity: 4 },
        },
        defaultLanguage: "en",
        photos: "none",
        photoUrls: {},
      });
    }
    return Response.json({
      menuVersionId,
      ordering: { state },
      soldOut: { products, optionLabels: ["oil"] },
    });
  });
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const dish = { ...shareableDish, counted: true, productId: "pepper", menuItemId: "roast" };
  const main = openMenu(
    "none",
    {},
    {
      ...menu,
      members: [dish],
      ordering: { edition: "lunch", maxQuantity: 4 },
    },
    undefined,
    undefined,
    { order: { place: "garden", label: "Garden", pass: "visit" } },
  );
  const customer = main.querySelector("customer-menu-page")!;
  await customer.updateComplete;
  expect(read.mock.calls[0]?.[0]).toBe("/_order/api/live/garden");
  const add = page.getByRole("button", { name: "Add Roast pepper" });
  await vi.advanceTimersByTimeAsync(0);
  await customer.updateComplete;
  expect(add.element()).toBeVisible();
  products = ["pepper"];
  await vi.advanceTimersByTimeAsync(9999);
  expect(read).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await expect.element(page.getByText("Sold out", { exact: true })).toBeVisible();
  expect(customer.menu!.ordering!.soldOutLabels).toEqual(["oil"]);
  expect(add.query()).toBeNull();
  visibility.mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange"));
  products = [];
  await vi.advanceTimersByTimeAsync(20000);
  expect(read).toHaveBeenCalledTimes(2);
  visibility.mockReturnValue("visible");
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(add).toBeVisible();
  await add.click();
  expect(read).toHaveBeenCalledTimes(4);
  products = ["pepper"];
  await page.getByRole("button", { name: /View order/ }).click();
  await expect
    .poll(() => customer.shadowRoot!.querySelector(".order-line")?.textContent)
    .toContain("Sold out");
  await expect
    .element(customer.shadowRoot!.querySelector<HTMLElement>(".order-line strong"))
    .toBeVisible();
  expect(read).toHaveBeenCalledTimes(5);

  products = [];
  state = "closed";
  await vi.advanceTimersByTimeAsync(10000);
  const closed = page.getByRole("status").getByText("Online orders are closed", { exact: true });
  await expect.element(closed, { timeout: 2500 }).toBeVisible();
  expect(customer.shadowRoot!.querySelector(".order-line")?.textContent).toContain("€6.50");
  await page.getByRole("button", { name: "Roast pepper (1)" }).click();
  await expect.element(page.getByRole("button", { name: "Increase Roast pepper" })).toBeDisabled();
  await expect.element(page.getByRole("button", { name: "Decrease Roast pepper" })).toBeEnabled();
  await page.getByRole("button", { name: "Back to menu" }).click();
  await expect.element(page.getByRole("link", { name: "Roast pepper" })).toBeVisible();
  await expect.element(closed).toBeVisible();
  expect(add.query()).toBeNull();
  const bar = page.getByRole("button", { name: /View order/ });
  await expect.element(bar).toBeVisible();
  state = "open";
  menuVersionId = "dinner";
  for (const edition of ["dinner", "supper"]) {
    const key = JSON.stringify(["guest-basket", location.pathname, edition]);
    onTestFinished(() => sessionStorage.removeItem(key));
  }
  await vi.advanceTimersByTimeAsync(10000);
  await expect.poll(() => customer.menu?.name, { timeout: 2500 }).toBe("Evening");
  const notice = page.getByText("The menu has changed", { exact: true });
  await expect.element(notice).toBeVisible();
  expect(document.getElementById("customer-menu-data")!.textContent).toContain('"pass":"visit"');
  expect(closed.query()).toBeNull();
  await page.getByRole("button", { name: "View order (1) €8.00" }).click();
  await expect.element(page.getByRole("heading", { name: "Your order" })).toBeVisible();
  expect(notice.query()).toBeNull();
  expect(customer.shadowRoot!.querySelector(".order-line")?.textContent).toContain("€8.00");
  menuVersionId = "supper";
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(page.getByRole("status").getByText("The menu has changed")).toBeVisible();
  expect(customer.shadowRoot!.querySelector(".order-line")?.textContent).toContain("Sold out");
  expect(customer.shadowRoot!.querySelector(".guest-order")?.textContent).toContain("€0.00");
  await page.getByRole("button", { name: "Roast pepper (1)" }).click();
  await page.getByRole("button", { name: "Decrease Roast pepper" }).click();
  await expect.element(page.getByRole("heading", { name: "Evening" })).toBeVisible();
  expect(bar.query()).toBeNull();
  expect(add.query()).toBeNull();
  const calls = read.mock.calls.length;
  main.remove();
  await vi.advanceTimersByTimeAsync(10000);
  expect(read).toHaveBeenCalledTimes(calls);
});

it("reopens the ordering dish in the linked language without leaving its table", async () => {
  const table = "/_order/t/guest";
  atPath(table + "#es/dish/" + dishId);
  const published = {
    ...menu,
    members: [shareableDish],
    ordering: { edition: "lunch", maxQuantity: 4 },
  };
  const read = vi.spyOn(window, "fetch").mockImplementation(async (url) =>
    String(url).includes("/api/menu/")
      ? Response.json({
          address: "",
          photos: "none",
          defaultLanguage: "en",
          photoUrls: {},
          menu: {
            ...published,
            language: "es",
            members: [{ ...shareableDish, name: "Daily special" }],
          },
        })
      : Response.json({
          menuVersionId: "lunch",
          ordering: { state: "open" },
          soldOut: { products: [], optionLabels: [] },
        }),
  );
  onTestFinished(() => read.mockRestore());
  const main = openMenu("none", {}, published, undefined, undefined, {
    address: "",
    order: { place: "garden", label: "Garden" },
  });
  expect(read.mock.calls[0]?.[0]).toBe("/_order/api/menu/lunch/es");
  await expect
    .element(page.getByRole("heading", { name: "Daily special", level: 1 }))
    .toBeVisible();
  const english = main.querySelector<HTMLAnchorElement>('a[hreflang="en"]')!;
  expect(english.getAttribute("href")).toBe(table + "#en/dish/" + dishId);
  english.click();
  await expect.element(page.getByRole("heading", { name: "Roast pepper", level: 1 })).toBeVisible();
  expect(location.pathname).toBe(table);
  expect(location.hash).toBe("#en/dish/" + dishId);
});

it("shows a slow availability reply while the next press is still waiting", async () => {
  atPath("/_order/t/guest");
  const pending: ((response: Response) => void)[] = [];
  const read = vi.spyOn(window, "fetch").mockImplementation(
    () =>
      new Promise<Response>((resolve) => {
        pending.push(resolve);
      }),
  );
  onTestFinished(() => read.mockRestore());
  const main = openMenu(
    "none",
    {},
    {
      ...menu,
      members: [{ ...shareableDish, counted: true, productId: "pepper", menuItemId: "roast" }],
      ordering: { edition: "lunch", maxQuantity: 4 },
    },
    undefined,
    undefined,
    { order: { place: "garden", label: "Garden" } },
  );
  const customer = main.querySelector("customer-menu-page")!;
  await customer.updateComplete;
  expect(customer.shadowRoot!.querySelector(".place")?.textContent).toContain("Garden");
  expect(page.getByRole("button", { name: "Add Roast pepper" }).query()).toBeNull();
  customer.click();
  const reply = (products: string[]) =>
    Response.json({
      menuVersionId: "lunch",
      ordering: { state: "open" },
      soldOut: { products, optionLabels: [] },
    });
  pending[0]!(reply(["pepper"]));
  await expect.element(page.getByText("Sold out", { exact: true })).toBeVisible();
  expect(read.mock.calls[1]?.[1]?.cache).toBe("no-store");
  pending[1]!(reply([]));
  await expect.element(page.getByRole("button", { name: "Add Roast pepper" })).toBeVisible();
});

function startBasketCheck(table: string, reply: () => unknown) {
  atPath("/_order/t/" + table);
  const key = JSON.stringify(["guest-basket", location.pathname, "lunch"]);
  onTestFinished(() => {
    sessionStorage.removeItem(key);
    vi.restoreAllMocks();
  });
  const soldOut = { products: [] as string[], optionLabels: [] };
  const live = { menuVersionId: "lunch", ordering: { state: "open" }, soldOut };
  const read = vi
    .spyOn(window, "fetch")
    .mockImplementation(async (url) => Response.json(url === "/_order/api/check" ? reply() : live));
  const order = { place: "garden", label: "Garden", pass: "visitor" };
  return { read, order, soldOut };
}

it("checks only on request, shows the box price and clears it on editing", async () => {
  const lines = [{ key: "0", price: "7.00" }];
  let quote: unknown = { lines, differences: [{ key: null, what: "price" }], total: "7.00" };
  const { read, order } = startBasketCheck("check", () => quote);
  const dish = { ...shareableDish, counted: true, productId: "pepper", menuItemId: "roast" };
  const limits = { edition: "lunch", maxQuantity: 4 };
  const bread = { ...dish, name: "Bread", productId: "bread", menuItemId: "bun" };
  const publishedMenu = { ...menu, members: [dish, bread], ordering: limits };
  const main = openMenu("none", {}, publishedMenu, undefined, undefined, { order });
  await page.getByRole("button", { name: "Add Roast pepper" }).click();
  await page.getByRole("button", { name: /View order/ }).click();
  expect(read.mock.calls.some(([url]) => url === "/_order/api/check")).toBe(false);
  const check = page.getByRole("button", { name: "Check order" });
  expect(check.query()).toBeTruthy();
  await check.click();
  const lastRequest = () => read.mock.calls.filter(([u]) => u === "/_order/api/check").at(-1)![1];
  const request = lastRequest();
  expect(request?.method).toBe("POST");
  expect(new Headers(request?.headers).get("Authorization")).toBe("Bearer visitor");
  const pick = { menuItemId: "roast", variantId: null, options: [], extras: [] };
  expect(JSON.parse(String(request?.body))).toEqual({
    menuVersionId: "lunch",
    expectedTotal: "6.50",
    dishes: [{ kind: "dish", key: "0", quantity: 1, ...pick }],
  });
  await expect.element(page.getByRole("alert")).toHaveTextContent("€7.00");
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("button", { name: "View order (1) €7.00" }).click();
  const lastBody = () => JSON.parse(String(lastRequest()?.body));
  quote = { lines: [], differences: [{ key: null, what: "choice" }], total: "0.00" };
  await check.click();
  expect(lastBody().expectedTotal).toBe("7.00");
  await check.click();
  expect(lastBody().expectedTotal).toBe("7.00");
  await page.getByRole("button", { name: "Roast pepper (1)" }).click();
  await page.getByRole("button", { name: "Increase Roast pepper" }).click();
  expect(page.getByRole("alert").query()).toBeNull();
  quote = { lines: [], differences: [{ key: "0", what: "sold_out" }], total: "0.00" };
  await check.click();
  const root = main.querySelector("customer-menu-page")!.shadowRoot!;
  expect(root.querySelector(".guest-order")?.textContent).toContain("€0.00");
  expect(check.query()).toBeNull();
  expect(root.querySelector(".order-line strong")?.textContent).toBe("Sold out");
  await page.getByRole("button", { name: "Decrease Roast pepper" }).click();
  expect(check.query()).toBeNull();
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("button", { name: "Add Bread" }).click();
  await page.getByRole("button", { name: /View order/ }).click();
  expect(root.querySelector(".order-line strong")?.textContent).toBe("Sold out");
  await check.click();
  quote = { lines: [{ key: "1", price: "6.50" }], differences: [], total: "6.50" };
  await check.click();
  expect(lastBody().dishes).toEqual([
    { ...pick, kind: "dish", key: "1", quantity: 1, menuItemId: "bun" },
  ]);
  expect(lastBody().expectedTotal).toBe("6.50");
  expect(root.querySelector("wt-notice")?.textContent).toContain("Order checked");
  expect(root.querySelector(".order-line strong")?.textContent).toBe("Sold out");
  expect(check.query()).toBeTruthy();
  for (const [what, words] of [
    ["choice", "A dish in your order is no longer available."],
    ["not_on_menu", "The menu has changed"],
    ["time_closed", "Online orders are closed"],
  ]) {
    quote = { lines: [], differences: [{ key: null, what }], total: "0.00" };
    await check.click();
    expect(root.textContent).toContain(words);
  }
  expect(check.query()).toBeNull();
});

it("keeps the checked prices but drops stale messages and sets late dishes aside", async () => {
  const members = ["Soup", "Bread", "Tea"].map((name) => ({
    ...shareableDish,
    counted: true,
    name,
    menuItemId: name,
    productId: name,
  }));
  const lines = members.map((_, i) => ({ key: String(i), price: "7.00" }));
  let quote: unknown = { lines, differences: [], total: "21.00" };
  const { order, soldOut } = startBasketCheck("late", () => quote);
  const published = { ...menu, members, ordering: { edition: "lunch", maxQuantity: 4 } };
  const main = openMenu("none", {}, published, undefined, undefined, { order });
  const root = main.querySelector("customer-menu-page")!.shadowRoot!;
  for (const dish of members) await page.getByRole("button", { name: "Add " + dish.name }).click();
  await page.getByRole("button", { name: /View order/ }).click();
  const check = page.getByRole("button", { name: "Check order" });
  await check.click();
  expect(root.textContent).toContain("Order checked");
  soldOut.products = ["Soup"];
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => root.textContent).toContain("€14.00");
  expect.soft(root.textContent).not.toContain("Order checked");
  soldOut.products = [];
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => root.textContent).toContain("€21.00");
  quote = { lines: [], differences: ["0", "1"].map((key) => ({ what: "time_closed", key })) };
  await check.click();
  expect(root.querySelectorAll(".order-line[data-sold-out]")).toHaveLength(2);
  expect(root.querySelector(".order-summary")?.textContent).toContain("€7.00");
  expect(check.query()).toBeTruthy();
  quote = { lines: [], differences: [{ what: "time_closed", key: null }] };
  await check.click();
  expect(root.querySelector(".order-summary")?.textContent).toContain("€7.00");
});

const emptyBill = { courses: [], setMenus: [], discount: "0.00", total: "0.00" };

it("opens the only bill and follows its move and merge through reload until the visit ends", async () => {
  const code = crypto.randomUUID();
  atPath("/_order/t/" + code);
  const pass = crypto.randomUUID();
  const navigation = vi
    .spyOn(PerformanceNavigationTiming.prototype, "type", "get")
    .mockReturnValue("navigate");
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    sessionStorage.removeItem("guest-visit:" + code);
    sessionStorage.removeItem("guest-bill:" + code);
  });
  const reads: string[] = [];
  let ended = false;
  const read = vi.spyOn(window, "fetch").mockImplementation(async (url) => {
    if (url === "/_order/api/visits") return Response.json({ pass });
    if (url === "/_order/api/live/garden")
      return Response.json({
        menuVersionId: "lunch",
        ordering: { state: "open" },
        soldOut: { products: [], optionLabels: [] },
      });
    reads.push(String(url));
    if (ended) return Response.json({ error: { code: "visit.ended" } }, { status: 410 });
    const selected = url !== "/_order/api/table";
    return Response.json({
      table: { name: selected ? "Window" : "Patio", area: "Garden" },
      ordering: { state: "open" },
      place: "garden",
      bills: [{ billId: "first", number: 1, name: null }],
      ...(selected && {
        bill: { ...emptyBill, billId: "merged", number: 1, name: null },
      }),
    });
  });
  const open = () =>
    openMenu(
      "none",
      {},
      {
        ...menu,
        members: [{ ...shareableDish, counted: true, productId: "pepper", menuItemId: "roast" }],
        ordering: { edition: "lunch", maxQuantity: 4 },
      },
      undefined,
      undefined,
      { order: { place: "garden", label: "Original", visit: true } },
    );
  const main = open();
  await vi.advanceTimersByTimeAsync(0);
  await expect.poll(() => reads).toEqual(["/_order/api/table", "/_order/api/table/first"]);
  expect(read).toHaveBeenCalledWith(
    "/_order/api/table/first",
    expect.objectContaining({
      cache: "no-store",
      headers: { Authorization: "Bearer " + pass, "Accept-Language": "en" },
    }),
  );
  await expect.element(page.getByText("Window")).toBeVisible();
  main.remove();
  document.querySelector("#customer-menu-data")!.remove();
  navigation.mockReturnValue("reload");
  const second = open();
  await vi.advanceTimersByTimeAsync(0);
  await expect.poll(() => reads.slice(2)).toEqual(["/_order/api/table/merged"]);
  await expect.element(page.getByText("Window")).toBeVisible();
  const add = page.getByRole("button", { name: "Add Roast pepper" });
  expect(add.query()).toBeTruthy();
  ended = true;
  await vi.advanceTimersByTimeAsync(10000);
  await expect.poll(() => page.getByText("Window").query()).toBeNull();
  await vi.advanceTimersByTimeAsync(10000);
  expect(add.query()).toBeNull();
  expect(reads).toHaveLength(4);
  second.remove();
  document.querySelector("#customer-menu-data")!.remove();
  ended = false;
  open();
  await expect.poll(() => reads.slice(4)).toEqual(["/_order/api/table/merged"]);
  await expect.element(page.getByText("Window")).toBeVisible();
  expect(read.mock.calls.filter(([url]) => url === "/_order/api/visits")).toHaveLength(1);
});

it("chooses by number and name, reopens from the table and follows a moved bill alone", async () => {
  const code = crypto.randomUUID();
  atPath("/_order/t/" + code);
  vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("navigate");
  onTestFinished(() => {
    vi.restoreAllMocks();
    sessionStorage.removeItem("guest-visit:" + code);
    sessionStorage.removeItem("guest-bill:" + code);
  });
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const replies: (() => void)[] = [];
  let delayedRead = false;
  let movedName = "Window";
  const bills = [
    { billId: "a", number: 1, name: "Alex" },
    { billId: "b", number: 2, name: "Sam" },
  ];
  const reads: string[] = [];
  let call = "none";
  let billRequested = false;
  const posts: RequestInit[] = [];
  vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    if (url === "/_order/api/call") {
      posts.push(init!);
      if (posts.length <= 2)
        await new Promise<void>((resolve) => {
          replies.push(resolve);
        });
      if (posts.length === 1 || posts.length === 3) return new Response(null, { status: 503 });
      if (posts.length === 2) call = "calling";
      else billRequested = true;
      url = "/_order/api/table/a";
    }
    if (url === "/_order/api/visits") return Response.json({ pass: code });
    if (url === "/_order/api/live/garden")
      return Response.json({
        menuVersionId: "lunch",
        ordering: { state: "open" },
        soldOut: { products: [], optionLabels: [] },
      });
    reads.push(String(url));
    const delayed = reads.length === 3;
    if (reads.length === 2 || delayed)
      await new Promise<void>((resolve) => {
        replies.push(resolve);
      });
    const bill = bills.find((b) => url === "/_order/api/table/" + b.billId);
    const movedAlone = bill?.billId === "a";
    const snapshot = {
      table: { name: movedAlone ? movedName : "Patio", area: "Garden" },
      ordering: { state: "open" },
      place: "garden",
      bills: movedAlone ? [bill] : bills,
      movedAlone,
      call,
      billRequested,
      bill: bill && {
        ...bill,
        ...emptyBill,
        setMenus: [{ id: "lunch", name: "Lunch", price: "12.00" }],
        total: "12.00",
        paid: "2.50",
        waiting: "3.50",
        owed: "6.00",
        payments: [],
      },
    };
    const response = Response.json(init?.method === "POST" ? { table: snapshot } : snapshot);
    if (delayed) {
      const read = response.json.bind(response);
      response.json = async () => {
        const body: unknown = await read();
        delayedRead = true;
        return body;
      };
    }
    return response;
  });
  openMenu(
    "none",
    {},
    { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } },
    undefined,
    undefined,
    { order: { place: "garden", label: "Original", visit: true } },
  );
  const question = page.getByText("Which bill is yours?");
  await expect.element(page.getByText("Patio")).toBeVisible();
  expect(question.query()).not.toBeNull();
  expect(question.element().tagName).toBe("H2");
  expect(page.getByRole("button", { name: /Patio/ }).query()).toBeNull();
  expect(reads).toEqual(["/_order/api/table"]);
  await expect.element(page.getByText("Bill 2")).toBeVisible();
  const firstChoice = page.getByRole("button", { name: /Sam/ }).element();
  expect(firstChoice).not.toHaveAttribute("aria-pressed");
  expect(firstChoice.querySelector('[part="chevron"]')).not.toBeNull();
  await page.getByText("Sam", { exact: true }).click();
  await expect.poll(() => reads.at(-1)).toBe("/_order/api/table/b");
  await vi.advanceTimersByTimeAsync(10000);
  expect(reads.at(2)).toBe("/_order/api/table/b");
  replies[0]!();
  await expect.element(question).not.toBeInTheDocument();
  const picker = page.getByRole("button", { name: /Patio/ });
  expect(picker.element()).toHaveAttribute("aria-expanded", "false");
  await picker.click();
  await expect.element(picker).toHaveAttribute("aria-expanded", "true");
  expect(page.getByRole("button", { name: /Sam/ }).element()).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(page.getByRole("button", { name: /Alex/ }).element()).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.getByText("Alex").click();
  await expect.element(page.getByText("Window")).toBeVisible();
  replies[1]!();
  await expect.poll(() => delayedRead).toBe(true);
  expect(sessionStorage.getItem("guest-bill:" + code)).toBe(code + ":a");
  await expect.element(page.getByText("Window")).toBeVisible();
  expect(page.getByRole("button", { name: /Window/ }).query()).toBeNull();
  expect(question.query()).toBeNull();
  const waiter = page.getByRole("button", { name: "Call waiter" });
  await expect.element(waiter, { timeout: 2000 }).toBeVisible();
  await waiter.click();
  await page.getByRole("tab", { name: "Our order" }).click();
  await expect.element(waiter, { timeout: 1000 }).toHaveAttribute("aria-busy", "true");
  const before = reads.length;
  movedName = "Terrace";
  await vi.advanceTimersByTimeAsync(10000);
  expect(reads.length).toBeGreaterThan(before);
  await expect.element(page.getByText("Terrace", { exact: true })).toBeVisible();
  await expect.element(waiter).toHaveAttribute("aria-busy", "true");
  replies[2]!();
  const failed = page.getByRole("alert").getByText("Request unsuccessful, please try again.");
  await expect.element(failed).toBeVisible();
  movedName = "Window";
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(page.getByText("Window", { exact: true })).toBeVisible();
  await expect.element(failed).toBeVisible();
  await waiter.click();
  await vi.advanceTimersByTimeAsync(10000);
  const root = page.getByText("Garden", { exact: true }).element().getRootNode() as ShadowRoot;
  expect(root.querySelector("[data-pay-received]")?.textContent ?? "").toMatch(/Paid.*2\.50/s);
  expect(root.querySelector("[data-pay-reserved]")?.textContent ?? "").toMatch(/3\.50/s);
  expect(root.querySelector("[data-pay-outstanding]")?.textContent ?? "").toMatch(
    /Still to pay.*6\.00/s,
  );
  const live = root.querySelector('article > .order-announcement[role="status"]');
  expect(live).toHaveTextContent(/^$/);
  const tab = page.getByRole("tab", { name: "Our order" });
  (tab.element() as HTMLElement).focus();
  expect(tab.element().matches(":focus")).toBe(true);
  replies[3]!();
  await expect.element(page.getByText("Calling a waiter", { exact: true }).first()).toBeVisible();
  expect(live).toHaveTextContent("Calling a waiter");
  expect(tab.element().matches(":focus")).toBe(true);
  expect(posts[1]?.method).toBe("POST");
  expect(new Headers(posts[1]?.headers).get("Authorization")).toBe("Bearer " + code);
  expect(JSON.parse(String(posts[1]?.body))).toEqual({ what: "waiter", billId: "a" });
  call = "coming";
  await page.getByRole("tab", { name: "Our order" }).click();
  await expect.element(page.getByText("A waiter is on the way").first()).toBeVisible();
  expect(live).toHaveTextContent("A waiter is on the way");
  const ask = page.getByRole("button", { name: "Ask for the bill" });
  expect(
    (ask.element().getRootNode() as ShadowRoot).host.closest("wt-foot-button-bar"),
  ).not.toBeNull();
  await ask.click();
  await expect.element(failed).toBeVisible();
  expect(failed.element().closest("wt-foot-button-bar")).toBe(
    (ask.element().getRootNode() as ShadowRoot).host.closest("wt-foot-button-bar"),
  );
  await ask.click();
  await expect.element(page.getByText("Bill requested").first()).toBeVisible();
  expect(live).toHaveTextContent("Bill requested");
  expect(JSON.parse(String(posts[3]?.body))).toEqual({ what: "bill", billId: "a" });
  expect(page.getByRole("button", { name: "Pay" }).query()).toBeNull();
});

it.each([null, "later"])("edits a shared dish (course=%s)", async (courseId) => {
  const code = crypto.randomUUID();
  atPath("/_order/t/" + code);
  vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("navigate");
  onTestFinished(() => {
    vi.restoreAllMocks();
    for (const prefix of ["guest-visit:", "guest-bill:", "guest-dish:"])
      sessionStorage.removeItem(prefix + code);
  });
  const dish = {
    ...shareableDish,
    counted: true,
    productId: "pepper",
    menuItemId: "roast",
    modifiers: [
      {
        kind: "options" as const,
        listId: "heat",
        name: "Heat",
        labels: ["Mild", "Hot"],
        labelIds: ["a", "b"],
        defaultLabelId: "a",
      },
    ],
  };
  const ordering = { state: "open" };
  const line = {
    ...dish,
    lineId: "line",
    canChange: true,
    moveTo: [{ courseId: "later", name: "Dessert" }],
    variantId: null,
    options: [{ listId: "heat", labelId: "b" }],
    extras: [],
    choices: ["Hot"],
    quantity: 2,
    cancelledQuantity: 0,
    state: "held",
    price: "13.00",
    setMenu: null,
  };
  const label = { billId: "ours", number: 1, name: null };
  let cancelled = false;
  let finish!: (response: Response) => void;
  const cancellation = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const writes: unknown[] = [];
  vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    if (url === "/_order/api/visits") return Response.json({ pass: code });
    if (url === "/_order/api/live/garden")
      return Response.json({
        menuVersionId: "lunch",
        ordering,
        soldOut: { products: [], optionLabels: [] },
      });
    if (url === "/_order/api/dishes/line") {
      writes.push(JSON.parse(String(init?.body)));
      if (writes.length === 1)
        return Response.json({ error: { code: "order.changed" } }, { status: 409 });
      return cancellation;
    }
    return Response.json({
      table: { name: "Patio", area: "Garden" },
      ordering,
      bills: [label],
      bill: {
        ...label,
        ...emptyBill,
        total: cancelled ? "0.00" : "13.00",
        courses: cancelled ? [] : [{ name: "Main", after: null, dishes: [line] }],
      },
    });
  });
  openMenu(
    "none",
    {},
    { ...menu, members: [dish], ordering: { edition: "lunch", maxQuantity: 4 } },
    undefined,
    undefined,
    { order: { place: "garden", label: "Patio", visit: true } },
  );
  await page.getByRole("tab", { name: "Our order" }).click();
  const button = (name: string | RegExp) => page.getByRole("button", { name });
  await expect.element(button("Change Roast pepper"), { timeout: 1500 }).toBeVisible();
  await button("Change Roast pepper").click();
  await button("Decrease Roast pepper").click();
  await expect.element(page.getByRole("radio", { name: "Keep this course" })).toBeChecked();
  if (courseId) await page.getByRole("radio", { name: "Dessert" }).click();
  await button(/Save.*6.50/).click();
  await expect.element(page.getByRole("alert")).toHaveTextContent("The order has changed.");
  expect(writes[0]).toMatchObject({
    billId: "ours",
    change: {
      kind: "edit",
      quantity: 1,
      options: line.options,
      extras: [],
      expectedPrice: "6.50",
      courseId,
    },
  });
  await button("Cancel dish").click();
  await button("Back to menu").click();
  await expect.element(page.getByRole("tab", { name: "Our order" })).toBeVisible();
  expect(button("Change Roast pepper").query()).toBeNull();
  cancelled = true;
  finish(Response.json({ table: {} }));
  await expect.element(page.getByText("Nothing ordered yet")).toBeVisible();
  expect(writes[1]).toMatchObject({ billId: "ours", change: { kind: "cancel" } });
});

it("reload resumes the same payment and Back stops only this table checkout", async () => {
  const pass = crypto.randomUUID();
  atPath("/_order/t/" + pass);
  const navigation = vi
    .spyOn(PerformanceNavigationTiming.prototype, "type", "get")
    .mockReturnValue("navigate");
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    for (const prefix of ["guest-visit:", "guest-bill:", "guest-pay:"])
      sessionStorage.removeItem(prefix + pass);
  });
  const starts: string[] = [];
  const stops: string[] = [];
  const paymentId = crypto.randomUUID();
  const billId = crypto.randomUUID();
  let paid = false;
  let waiting = "0.00";
  let refused = false;
  const collection = sessionStorage.getItem("collection-checkout");
  vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    if (url === "/_order/api/visits") return Response.json({ pass });
    if (url === "/_order/api/live/garden") return new Response(null, { status: 503 });
    if (url === "/_order/api/payments/" + paymentId)
      return Response.json({ version: 1, state: paid ? "paid" : "waiting" });
    if (url === "/_order/api/payments/" + paymentId + "/stop") {
      stops.push(new Headers(init?.headers).get("Authorization")!);
      return Response.json({ payment: { paymentId, state: "waiting" } });
    }
    if (url === "/_order/api/payments") {
      if (!refused) {
        refused = true;
        const error = { code: "order.payment_in_flight", params: {} };
        return Response.json({ error }, { status: 409 });
      }
      starts.push(String(init?.body));
      if (starts.length === 1) throw new TypeError("lost reply");
      return Response.json({
        payment: { paymentId, state: "waiting", payUrl: "https://example.org/pay" },
      });
    }
    if (paid) return new Response(null, { status: 410 });
    const label = { billId, number: 1, name: null };
    return Response.json({
      table: { name: "Patio", area: "Garden" },
      ordering: { state: "open" },
      call: "none",
      bills: [label],
      bill: {
        ...label,
        ...emptyBill,
        payments: [],
        paid: "0.00",
        waiting,
        owed: "6.00",
        total: waiting === "0.00" ? "6.00" : "9.00",
      },
    });
  });
  const order = { place: "garden", label: "Patio", visit: true, tablePay: true };
  const lunch = { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } };
  const open = () => openMenu("none", {}, lunch, undefined, undefined, { order });
  const main = open();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.getByRole("tab", { name: "Our order" }).click();
  await expect.element(button("Pay"), { timeout: 1500 }).toBeVisible();
  await button("Pay").click();
  await page.getByRole("textbox", { name: "Email, for your receipt" }).fill("a@example.org");
  await button("Pay").click();
  await expect.element(page.getByText("Another payment is in progress.")).toBeVisible();
  expect(page.getByRole("alert").element().getAttribute("slot")).toBe("message");
  waiting = "3.00";
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(button("Pay")).not.toBeInTheDocument();
  waiting = "0.00";
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(button("Pay")).toBeVisible();
  expect(page.getByRole("alert").query()).toBeNull();
  await button("Pay").click();
  expect(page.getByRole("tab", { name: "Our order" }).query()).toBeNull();
  await expect.element(page.getByText("Everything · €6.00")).toBeVisible();
  await page.getByRole("textbox", { name: "Email, for your receipt" }).fill("a@example.org");
  await button("Pay").click();
  await expect.element(page.getByText("Request unsuccessful, please try again.")).toBeVisible();
  main.remove();
  document.querySelector("#customer-menu-data")!.remove();
  navigation.mockReturnValue("reload");
  open();
  await expect
    .element(page.getByRole("link", { name: "Pay" }))
    .toHaveAttribute("href", "https://example.org/pay");
  expect(starts).toEqual([starts[0], starts[0]]);
  expect(JSON.parse(starts[0]!)).toEqual({
    submissionId: expect.any(String),
    table: {
      billId,
      toBill: "6.00",
      tip: "0.00",
      what: { kind: "everything" },
      receipt: { kind: "email", email: "a@example.org", language: "en" },
    },
  });
  await button("Back").click();
  await expect.poll(() => stops).toEqual(["Bearer " + pass]);
  await expect.element(page.getByText("Stop requested. Checking the payment…")).toBeVisible();
  expect(sessionStorage.getItem("collection-checkout")).toBe(collection);
  paid = true;
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(page.getByText("Paid", { exact: true })).toBeVisible();
  await expect.element(page.getByText("€6.00", { exact: true })).toBeVisible();
  expect(starts).toHaveLength(2);
});

it.each(["paid", "waiting"])("returns from the card page once (%s)", async (state) => {
  const code = crypto.randomUUID();
  const pass = crypto.randomUUID();
  const paymentId = crypto.randomUUID();
  atPath("/_order/t/" + code);
  vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("navigate");
  onTestFinished(() => {
    vi.restoreAllMocks();
    for (const key of [
      "guest-visit:" + code,
      "guest-bill:" + pass,
      "guest-pay:" + pass,
      "guest-payment:" + paymentId,
    ])
      sessionStorage.removeItem(key);
  });
  let scans = 0;
  let charges = 0;
  const label = { billId: crypto.randomUUID(), number: 1, name: null };
  vi.spyOn(window, "fetch").mockImplementation(async (url) => {
    if (url === "/_order/api/visits")
      return Response.json({ pass: ++scans === 1 ? pass : "other" });
    if (url === "/_order/api/live/garden") return new Response(null, { status: 503 });
    if (url === "/_order/api/payments/" + paymentId)
      return Response.json({ version: 1, state, declined: state === "waiting" });
    if (url === "/_order/api/payments") {
      charges++;
      return Response.json({ payment: { paymentId, state: "waiting", payUrl: "#en/card" } });
    }
    return Response.json({
      table: { name: "Patio", area: "Garden" },
      ordering: { state: "open" },
      call: "none",
      bills: [label],
      bill: {
        ...label,
        ...emptyBill,
        payments: [],
        paid: "0.00",
        waiting: "0.00",
        owed: "6.00",
        total: "6.00",
      },
    });
  });
  const order = { place: "garden", label: "Patio", visit: true, tablePay: true };
  const open = () =>
    openMenu(
      "none",
      {},
      { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } },
      undefined,
      undefined,
      { order },
    );
  const main = open();
  await page.getByRole("tab", { name: "Our order" }).click();
  const pay = page.getByRole("button", { name: "Pay", exact: true });
  await pay.click();
  await page.getByRole("textbox", { name: "Email, for your receipt" }).fill("a@example.org");
  await pay.click();
  await expect.poll(() => location.hash).toBe("#en/card");
  main.replaceChildren();
  const data = document.querySelector("#customer-menu-data")!;
  data.textContent = JSON.stringify({ payment: { paymentId, state } });
  mountCustomerMenu(document);
  await expect.poll(() => location.hash).toBe("#en/payment/" + paymentId);
  main.remove();
  data.remove();
  open();
  if (state === "paid") await expect.element(page.getByText("Paid", { exact: true })).toBeVisible();
  else {
    await expect
      .element(page.getByRole("link", { name: "Pay" }))
      .toHaveAttribute("href", "#en/card");
    await expect.element(page.getByRole("button", { name: "Back" })).toBeEnabled();
  }
  expect([scans, charges]).toEqual([1, 1]);
});
